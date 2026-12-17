// Plain module (no "use client") so the server layout can inline the script as a string.
export const PREFS_KEY = "marrow.prefs";

/** The browser's toolbar color for each theme: the page background, not the device's dark mode. */
export const THEME_COLOR = { paper: "#faf8f4", contrast: "#0a0a0a" } as const;

/** Runs in <head> before first paint, so saved theme, text size, font, and language never flash. */
export const PREFS_BOOT_SCRIPT = `try{var p=JSON.parse(localStorage.getItem("${PREFS_KEY}")||"{}"),d=document.documentElement;if(p.theme==="contrast"){d.classList.add("dark");var m=document.querySelector('meta[name="theme-color"]');if(m)m.content="${THEME_COLOR.contrast}"}if(p.text)d.dataset.text=p.text;if(p.font)d.dataset.font=p.font;if(p.lang==="id"||p.lang==="en")d.lang=p.lang}catch(e){}`;
