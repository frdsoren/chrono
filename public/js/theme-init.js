// Applique le thème avant l'affichage pour éviter un flash.
(function () {
  var theme = null;
  try {
    theme = JSON.parse(localStorage.getItem('chrono:settings') || '{}').theme;
  } catch (e) {}
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.classList.add('theme-' + theme);
})();
