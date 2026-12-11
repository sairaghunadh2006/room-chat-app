export const THEME_KEY = "roomchat:theme";

/** Runs before first paint (inlined in <head>) so there's no light/dark flash. Defaults to the OS setting. */
export const themeInitScript = `(function(){try{var t=localStorage.getItem('${THEME_KEY}');if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';if(t==='dark')document.documentElement.classList.add('dark')}catch(e){}})()`;
