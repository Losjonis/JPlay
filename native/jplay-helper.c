/*
 * JPlay helper - Copyright (C) 2026 Jonis
 * GNU General Public License v3 (see LICENSE).
 *
 * Small native companion for the JPlay Electron app:
 *   - announces the AirPlay receiver on the local network through the
 *     Windows mDNS service (DnsServiceRegister, Windows 10 1809+), so no
 *     Bonjour installation is required;
 *   - performs the FairPlay (playfair) key decryption used by AirPlay
 *     screen mirroring.
 *
 * Protocol: one UTF-8 command per line on stdin, tab separated.
 *   SVC <instance> <type> <host> <ipv4> <port> [key=value ...]
 *   UNREG
 *   FP <hex message3 (164 bytes)> <hex ekey (72 bytes)>
 *   PING
 * Replies on stdout, one line each:
 *   OK SVC <type> | ERR SVC <type> <code> | FP <hex16> | ERR FP | PONG
 * When stdin closes, all services are deregistered and the helper exits.
 */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <windns.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <io.h>

#include "playfair/playfair.h"

#define MAX_SERVICES 8
#define MAX_PROPS 40
#define LINE_MAX_LEN 16384

typedef struct {
    DNS_SERVICE_REGISTER_REQUEST request;
    PDNS_SERVICE_INSTANCE instance;
    char type[64];
    int registered;
} service_t;

static service_t services[MAX_SERVICES];
static int service_count = 0;
static CRITICAL_SECTION out_lock;
static HANDLE dereg_event;
static volatile LONG pending_dereg = 0;

static void out_line(const char *fmt, const char *a, long b) {
    EnterCriticalSection(&out_lock);
    fprintf(stdout, fmt, a, b);
    fputc('\n', stdout);
    fflush(stdout);
    LeaveCriticalSection(&out_lock);
}

static wchar_t *utf8_to_wide(const char *s) {
    int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, NULL, 0);
    if (n <= 0) return NULL;
    wchar_t *w = (wchar_t *) calloc((size_t) n, sizeof(wchar_t));
    if (!w) return NULL;
    MultiByteToWideChar(CP_UTF8, 0, s, -1, w, n);
    return w;
}

static void WINAPI register_complete(DWORD status, PVOID ctx, PDNS_SERVICE_INSTANCE instance) {
    service_t *svc = (service_t *) ctx;
    if (instance) DnsServiceFreeInstance(instance);
    if (status == ERROR_SUCCESS) {
        svc->registered = 1;
        out_line("OK SVC %s", svc->type, 0);
    } else {
        out_line("ERR SVC %s %ld", svc->type, (long) status);
    }
}

static void WINAPI deregister_complete(DWORD status, PVOID ctx, PDNS_SERVICE_INSTANCE instance) {
    (void) status; (void) ctx;
    if (instance) DnsServiceFreeInstance(instance);
    if (InterlockedDecrement(&pending_dereg) <= 0) SetEvent(dereg_event);
}

static int split_tabs(char *line, char **parts, int max) {
    int n = 0;
    char *p = line;
    while (n < max) {
        parts[n++] = p;
        char *t = strchr(p, '\t');
        if (!t) break;
        *t = '\0';
        p = t + 1;
    }
    return n;
}

static void cmd_service(char **parts, int n) {
    /* parts: SVC instance type host ipv4 port props... */
    if (n < 6 || service_count >= MAX_SERVICES) {
        out_line("ERR SVC %s %ld", n > 2 ? parts[2] : "?", -1);
        return;
    }
    service_t *svc = &services[service_count];
    memset(svc, 0, sizeof(*svc));
    strncpy(svc->type, parts[2], sizeof(svc->type) - 1);

    char full[512];
    snprintf(full, sizeof(full), "%s.%s.local", parts[1], parts[2]);
    wchar_t *wname = utf8_to_wide(full);
    wchar_t *whost = utf8_to_wide(parts[3]);
    IP4_ADDRESS ip4 = 0;
    PIP4_ADDRESS pip4 = NULL;
    unsigned a, b, c, d;
    if (sscanf(parts[4], "%u.%u.%u.%u", &a, &b, &c, &d) == 4) {
        ip4 = (IP4_ADDRESS) (a | (b << 8) | (c << 16) | (d << 24));
        pip4 = &ip4;
    }
    WORD port = (WORD) atoi(parts[5]);

    int props = n - 6;
    if (props > MAX_PROPS) props = MAX_PROPS;
    PCWSTR keys[MAX_PROPS];
    PCWSTR values[MAX_PROPS];
    for (int i = 0; i < props; i++) {
        char *kv = parts[6 + i];
        char *eq = strchr(kv, '=');
        if (eq) *eq = '\0';
        keys[i] = utf8_to_wide(kv);
        values[i] = utf8_to_wide(eq ? eq + 1 : "");
    }

    svc->instance = DnsServiceConstructInstance(wname, whost, pip4, NULL, port, 0, 0,
                                                (DWORD) props, keys, values);
    for (int i = 0; i < props; i++) {
        free((void *) keys[i]);
        free((void *) values[i]);
    }
    free(wname);
    free(whost);
    if (!svc->instance) {
        out_line("ERR SVC %s %ld", svc->type, (long) GetLastError());
        return;
    }

    svc->request.Version = DNS_QUERY_REQUEST_VERSION1;
    svc->request.InterfaceIndex = 0;
    svc->request.pServiceInstance = svc->instance;
    svc->request.pRegisterCompletionCallback = register_complete;
    svc->request.pQueryContext = svc;
    svc->request.hCredentials = NULL;
    svc->request.unicastEnabled = FALSE;

    service_count++;
    DWORD r = DnsServiceRegister(&svc->request, NULL);
    if (r != DNS_REQUEST_PENDING) {
        service_count--;
        DnsServiceFreeInstance(svc->instance);
        svc->instance = NULL;
        out_line("ERR SVC %s %ld", svc->type, (long) r);
    }
}

static void deregister_all(void) {
    if (service_count == 0) return;
    ResetEvent(dereg_event);
    pending_dereg = service_count;
    for (int i = 0; i < service_count; i++) {
        service_t *svc = &services[i];
        svc->request.pRegisterCompletionCallback = deregister_complete;
        DWORD r = DnsServiceDeRegister(&svc->request, NULL);
        if (r != DNS_REQUEST_PENDING) {
            if (InterlockedDecrement(&pending_dereg) <= 0) SetEvent(dereg_event);
        }
    }
    WaitForSingleObject(dereg_event, 2500);
    for (int i = 0; i < service_count; i++) {
        if (services[i].instance) DnsServiceFreeInstance(services[i].instance);
        services[i].instance = NULL;
    }
    service_count = 0;
}

static int hex_decode(const char *hex, unsigned char *out, size_t len) {
    if (strlen(hex) < len * 2) return -1;
    for (size_t i = 0; i < len; i++) {
        unsigned v;
        if (sscanf(hex + 2 * i, "%2x", &v) != 1) return -1;
        out[i] = (unsigned char) v;
    }
    return 0;
}

static void cmd_fairplay(char **parts, int n) {
    unsigned char message3[164];
    unsigned char ekey[72];
    unsigned char key[16];
    if (n < 3 || hex_decode(parts[1], message3, sizeof(message3)) || hex_decode(parts[2], ekey, sizeof(ekey))) {
        out_line("ERR FP%s", "", 0);
        return;
    }
    playfair_decrypt(message3, ekey, key);
    char hex[33];
    for (int i = 0; i < 16; i++) sprintf(hex + 2 * i, "%02x", key[i]);
    out_line("FP %s", hex, 0);
    SecureZeroMemory(key, sizeof(key));
}

int main(void) {
    InitializeCriticalSection(&out_lock);
    dereg_event = CreateEvent(NULL, TRUE, FALSE, NULL);
    _setmode(_fileno(stdin), _O_BINARY);

    static char line[LINE_MAX_LEN];
    char *parts[MAX_PROPS + 8];
    while (fgets(line, sizeof(line), stdin)) {
        size_t len = strlen(line);
        while (len && (line[len - 1] == '\n' || line[len - 1] == '\r')) line[--len] = '\0';
        if (!len) continue;
        int n = split_tabs(line, parts, MAX_PROPS + 8);
        if (!strcmp(parts[0], "SVC")) cmd_service(parts, n);
        else if (!strcmp(parts[0], "UNREG")) { deregister_all(); out_line("OK UNREG%s", "", 0); }
        else if (!strcmp(parts[0], "FP")) cmd_fairplay(parts, n);
        else if (!strcmp(parts[0], "PING")) out_line("PONG%s", "", 0);
    }
    deregister_all();
    return 0;
}
