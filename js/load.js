(() => {
  const t = window.LOAD_TIME;
  for (const name of ["base", "overlay", "route", "maintenance", "sewer"]) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "css/" + name + ".css?t=" + t;
    document.head.appendChild(css);
  }
  for (const name of ["config", "sound", "modules", "game", "skills", "upgrade", "route", "bosses", "enemies", "tutorial"]) {
    const s = document.createElement("script");
    s.src = "js/" + name + ".js?t=" + t;
    s.async = false;
    document.body.appendChild(s);
  }
})();
