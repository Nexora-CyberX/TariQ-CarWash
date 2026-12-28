/**
 * @file Shared accessible home/gallery navigation, mobile focus handling and scroll state.
 */
'use strict';
/* Shared navigation on the home and gallery pages. */
(()=>{
  const header=document.getElementById('site-header'),menu=document.getElementById('nav-menu'),toggle=document.getElementById('menu-toggle'),backdrop=document.getElementById('nav-backdrop');
  const media=window.matchMedia('(max-width: 840px)');
  let open=false,scheduled=false;
  const links=[...menu.querySelectorAll('a')],regions=[document.querySelector('main'),document.querySelector('footer'),document.getElementById('mobile-action-bar'),document.getElementById('back-to-top')].filter(Boolean);
  /**
   * Toggle the mobile navigation, inert content, accessibility state and restore focus if requested.
   * @param {boolean} requested - Desired open or closed state.
   * @param {boolean} [restore] - Restore focus after closing.
   * @returns {void}
   */
  function setMenu(requested,restore=true){
    const wasOpen=open;open=Boolean(requested&&media.matches);
    menu.classList.toggle('open',open);menu.inert=media.matches&&!open;
    toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'Close menu':'Open menu');
    backdrop.hidden=!open;document.body.classList.toggle('menu-open',open);
    regions.forEach(r=>r.inert=open);
    if(open&&!wasOpen)links[0]?.focus();
    if(!open&&wasOpen&&restore&&media.matches)toggle.focus();
  }
  // Bind mobile menu actions, resize behavior and keyboard focus trapping.
  toggle.addEventListener('click',()=>setMenu(!open));backdrop.addEventListener('click',()=>setMenu(false));
  menu.addEventListener('click',e=>{if(e.target.closest('a'))setMenu(false,false);});
  media.addEventListener('change',()=>setMenu(false,false));setMenu(false,false);
  document.addEventListener('keydown',e=>{
    if(!open)return;
    if(e.key==='Escape'){e.preventDefault();setMenu(false);return;}
    if(e.key==='Tab'){
      const items=[toggle,...links],first=items[0],last=items[items.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    }
  });
  const backToTop=document.getElementById('back-to-top'),year=document.getElementById('year');
  if(backToTop)backToTop.addEventListener('click',()=>window.scrollTo({top:0}));
  if(year)year.textContent=new Date().getFullYear();
  /**
   * Update sticky header, back-to-top visibility and current homepage section.
   * @returns {void}
   */
  function sync(){
    header.classList.toggle('scrolled',window.scrollY>20);if(backToTop)backToTop.classList.toggle('show',window.scrollY>400);
    if(!document.body.classList.contains('home-page'))return;
    let active='home';const offset=Math.min(180,window.innerHeight*.3);
    for(const link of links){
      const hash=link.getAttribute('href');if(!hash?.startsWith('#'))continue;
      const section=document.getElementById(hash.slice(1));if(section&&section.getBoundingClientRect().top<=offset)active=section.id;
    }
    for(const link of links){if(link.getAttribute('href')==='#'+active)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');}
  }
  window.addEventListener('scroll',()=>{if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;sync();});}},{passive:true});
  sync();
})();