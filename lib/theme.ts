// Light or dark, shared by the script that runs before the page draws and the button that changes it.

export type Theme = 'dark' | 'light';

/** Where a choice made with the button is kept. Nothing there means: whatever the device uses. */
export const THEME_KEY = 'theme';

/**
 * Runs in <head> before anything is drawn, so the page never flashes the other theme. It:
 * - puts the saved theme on <html>, or the device's when none is saved, and follows the device from then on;
 * - turns on the browser-bar colour (theme-color) written for the theme shown. A page gives one for
 *   dark and one for light with `media`, but that goes by the device, not by the button. Pages with
 *   a single colour keep it. New ones arrive as you move between pages, so <head> is watched.
 */
export const THEME_SCRIPT = `(function(){
var d=document.documentElement,q=window.matchMedia?matchMedia('(prefers-color-scheme: light)'):null;
function bar(){
var t=d.getAttribute('data-theme'),l=document.querySelectorAll('meta[name="theme-color"]');
for(var i=0;i<l.length;i++){
var m=l[i],f=m.getAttribute('data-for')||(/dark|light/.exec(m.getAttribute('media')||'')||[])[0];
if(!f)continue;
var w=f===t?'all':'not all';
if(m.getAttribute('data-for')!==f)m.setAttribute('data-for',f);
if(m.getAttribute('media')!==w)m.setAttribute('media',w);
}}
function show(){
var t=null;try{t=localStorage.getItem('${THEME_KEY}')}catch(e){}
if(t!=='light'&&t!=='dark')t=q&&q.matches?'light':'dark';
if(d.getAttribute('data-theme')!==t)d.setAttribute('data-theme',t);
bar();
}
show();
if(q&&q.addEventListener)q.addEventListener('change',show);
new MutationObserver(bar).observe(document.head,{childList:true});
new MutationObserver(bar).observe(d,{attributes:true,attributeFilter:['data-theme']});
})()`;
