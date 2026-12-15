@echo off
rem Builds native\bin\jplay-helper.exe with the Visual Studio C++ Build Tools.
setlocal
for %%v in (18 2022 2019) do for %%e in (BuildTools Community Professional Enterprise) do (
  if not defined VSDIR if exist "%ProgramFiles(x86)%\Microsoft Visual Studio\%%v\%%e\VC\Auxiliary\Build\vcvars64.bat" set "VSDIR=%ProgramFiles(x86)%\Microsoft Visual Studio\%%v\%%e"
  if not defined VSDIR if exist "%ProgramFiles%\Microsoft Visual Studio\%%v\%%e\VC\Auxiliary\Build\vcvars64.bat" set "VSDIR=%ProgramFiles%\Microsoft Visual Studio\%%v\%%e"
)
if not defined VSDIR (
  echo No se encontraron las Build Tools de Visual Studio con C++.
  exit /b 1
)
call "%VSDIR%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cd /d "%~dp0"
if not exist bin mkdir bin
if not exist obj mkdir obj
cl /nologo /O2 /W3 /MT /D_CRT_SECURE_NO_WARNINGS /Foobj\ /Febin\jplay-helper.exe ^
  jplay-helper.c playfair\playfair.c playfair\omg_hax.c playfair\hand_garble.c ^
  playfair\modified_md5.c playfair\sap_hash.c ^
  /link dnsapi.lib || exit /b 1
echo OK: native\bin\jplay-helper.exe
