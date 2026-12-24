const stage = document.querySelector('.stage-art');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (stage && !reducedMotion) {
  let frame = 0;
  let nextTilt = 0;

  stage.addEventListener('pointermove', (event) => {
    const bounds = stage.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    nextTilt = Math.max(-8, Math.min(8, (x - 0.5) * 16));
    stage.style.setProperty('--light-x', `${Math.round(x * 100)}%`);
    stage.style.setProperty('--light-y', `${Math.round(y * 100)}%`);
    stage.classList.add('is-active');

    if (!frame) {
      frame = requestAnimationFrame(() => {
        stage.style.setProperty('--tilt', `${nextTilt}deg`);
        frame = 0;
      });
    }
  });

  stage.addEventListener('pointerleave', () => {
    stage.style.setProperty('--light-x', '50%');
    stage.style.setProperty('--light-y', '42%');
    stage.style.setProperty('--tilt', '0deg');
    stage.classList.remove('is-active');
  });
}
