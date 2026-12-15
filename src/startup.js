// Brand intro: Jonis Apps, then JPlay, whose logo flies into its place in the toolbar
// while the interface fades in underneath.
(() => {
  const overlay = document.getElementById('startup');
  const scenes = [...overlay.querySelectorAll('.startup-scene')];
  const backdrop = overlay.querySelector('.startup-backdrop');
  const app = [...document.querySelectorAll('body > header, body > main, body > footer')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const delay = (ms) => new Promise((r) => setTimeout(r, reduced ? Math.min(ms, 200) : ms));
  const block = (e) => e.stopImmediatePropagation();
  window.addEventListener('keydown', block, true);
  const show = (id) => { for (const s of scenes) s.hidden = s.id !== id; };
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

  async function fly() {
    const logo = overlay.querySelector('#startup-product img');
    const name = overlay.querySelector('#startup-product .startup-name');
    const target = document.querySelector('.brand img');
    const from = logo.getBoundingClientRect(), to = target.getBoundingClientRect();
    if (!from.width || !to.width) return;
    const ease = 'cubic-bezier(.65,0,.25,1)';
    target.style.visibility = 'hidden';
    logo.style.transformOrigin = '0 0';
    const flight = logo.animate([
      { transform: 'none', filter: 'drop-shadow(0 12px 30px #bd60852b)' },
      { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width})`, filter: 'drop-shadow(0 0 0 #0000)' },
    ], { duration: 680, easing: ease, fill: 'forwards' });
    name.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px) scale(.96)' }], { duration: 220, easing: 'ease-in', fill: 'forwards' });
    backdrop.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 520, delay: 120, easing: 'ease-out', fill: 'forwards' });
    for (const part of app) part.animate([{ opacity: 0, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 120, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'backwards' });
    await flight.finished;
    target.style.visibility = '';
  }

  async function play() {
    try {
      if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
      await Promise.all([...overlay.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
      await frame(); await frame();
      show('startup-brand'); await delay(1050);
      show('startup-product'); await delay(1100);
      if (!reduced) await fly();
    } finally {
      document.querySelector('.brand img').style.visibility = '';
      overlay.remove();
      for (const part of app) part.inert = false;
      window.removeEventListener('keydown', block, true);
    }
  }
  play();
})();
