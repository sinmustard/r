(() => {
  const t = window.LOAD_TIME;
  for (const name of ["base", "overlay", "route", "maintenance", "sewer", "commands"]) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "css/" + name + ".css?t=" + t;
    document.head.appendChild(css);
  }
  window.GAME_SCRIPTS_READY = new Promise((resolve, reject) => {
  for (const name of ["config", "sound", "modules", "game", "skills", "upgrade", "route", "bosses", "enemies", "gag", "tutorial"]) {
    const s = document.createElement("script");
    s.src = "js/" + name + ".js?t=" + t;
    s.async = false;
    s.onerror = () => reject(new Error("게임 코드 로딩 실패: " + name));
    if (name === "tutorial") s.onload = resolve;
    document.body.appendChild(s);
  }
  });
})();
