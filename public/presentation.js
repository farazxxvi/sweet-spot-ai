(() => {
  const slides = [
    'Sweet Spot: Life’s too short for boring sweets.',
    'The concept: pick the candy and find a price and location.',
    'How it works: choose, compare, and see results on a map.',
    'Technology behind the project: the website, price and location search, OpenStreetMap, and GitHub.',
    'The user experience: select your candy, compare results, and view the map.',
    'What makes it different: personalized candy search and an interactive OpenStreetMap map.',
    'Limitations and future potential: results depend on available data, with more features planned.',
    'Discover something sweet. Find it nearby.'
  ];
  // Begin downloading all eight slides together as soon as the page loads.
  const slideImages = slides.map((_, i) => {
    const preload = new Image();
    preload.src = `./slides/SS${i + 1}.webp`;
    return preload;
  });
  const slideshow = document.getElementById('presentation-slideshow');
  const image = document.getElementById('presentation-slide');
  const previous = document.getElementById('slide-previous');
  const next = document.getElementById('slide-next');
  const status = document.getElementById('slide-status');
  const fullscreen = document.getElementById('slide-fullscreen');
  let index = 0;

  function showSlide() {
    image.src = slideImages[index].src;
    image.alt = slides[index];
    status.textContent = `Slide ${index + 1} of ${slides.length}`;
    previous.disabled = index === 0;
    next.disabled = index === slides.length - 1;
  }

  if (!document.fullscreenEnabled || !slideshow.requestFullscreen) {
    fullscreen.hidden = true;
  } else {
    fullscreen.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement === slideshow) await document.exitFullscreen();
        else await slideshow.requestFullscreen();
      } catch {
        status.textContent = `Fullscreen unavailable. Slide ${index + 1} of ${slides.length}`;
      }
    });
    document.addEventListener('fullscreenchange', () => {
      const active = document.fullscreenElement === slideshow;
      const label = active ? 'Exit fullscreen' : 'Enter fullscreen';
      fullscreen.setAttribute('aria-label', label);
      fullscreen.setAttribute('title', label);
      fullscreen.setAttribute('aria-pressed', String(active));
      const enterIcon = fullscreen.querySelector('.fullscreen-icon-enter');
      const exitIcon = fullscreen.querySelector('.fullscreen-icon-exit');
      if (enterIcon) enterIcon.hidden = active;
      if (exitIcon) exitIcon.hidden = !active;
    });
  }

  previous.addEventListener('click', () => {
    if (index > 0) { index -= 1; showSlide(); }
  });
  next.addEventListener('click', () => {
    if (index < slides.length - 1) { index += 1; showSlide(); }
  });
})();
