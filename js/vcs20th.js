(function(){
  var nav=document.getElementById('nav');
  var toTop=document.getElementById('toTop');
  function onScroll(){
    nav.classList.toggle('scrolled',window.scrollY>40);
    toTop.classList.toggle('show',window.scrollY>600);
  }
  window.addEventListener('scroll',onScroll,{passive:true});onScroll();
  toTop.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'});});

  var menuBtn=document.getElementById('menuBtn'),navLinks=document.getElementById('navLinks');
  menuBtn.addEventListener('click',function(){
    var open=navLinks.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded',String(open));
  });
  navLinks.querySelectorAll('a').forEach(function(a){a.addEventListener('click',function(){navLinks.classList.remove('open');menuBtn.setAttribute('aria-expanded','false');});});

  var reveals=document.querySelectorAll('.reveal');
  if('IntersectionObserver' in window){
    var io=new IntersectionObserver(function(entries){
      entries.forEach(function(en){if(en.isIntersecting){en.target.classList.add('in');io.unobserve(en.target);}});
    },{threshold:.12,rootMargin:'0px 0px -40px 0px'});
    reveals.forEach(function(el,i){el.style.transitionDelay=(i%3)*90+'ms';io.observe(el);});
  }else{reveals.forEach(function(el){el.classList.add('in');});}

  var hero=document.getElementById('hero');
  var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine=window.matchMedia('(pointer: fine)').matches;
  if(!reduce&&fine&&window.innerWidth>720){
    hero.addEventListener('mousemove',function(e){
      var x=(e.clientX/window.innerWidth-.5)*2;
      var y=(e.clientY/window.innerHeight-.5)*2;
      document.querySelector('.sun').style.translate=(x*10)+'px '+(y*6)+'px';
      document.querySelector('.car').style.marginLeft=(x*12)+'px';
      document.querySelector('.palm.left').style.marginLeft=(x*-8)+'px';
      document.querySelector('.palm.right').style.marginRight=(x*-8)+'px';
    });
  }

  var colors=['#ff4f87','#ff8a3d','#ffd166','#3ee6d2','#fff4d6'];
  function celebrate(){
    if(reduce)return;
    var layer=document.getElementById('confettiLayer');
    for(var i=0;i<64;i++){
      (function(i){
        var p=document.createElement('span');
        p.className='confetti';
        p.style.left=(10+Math.random()*80)+'vw';
        p.style.background=colors[i%colors.length];
        p.style.setProperty('--x',(Math.random()*260-130)+'px');
        p.style.setProperty('--r',(Math.random()*900-450)+'deg');
        p.style.setProperty('--dur',(2.6+Math.random()*2.2)+'s');
        p.style.animationDelay=(Math.random()*.7)+'s';
        p.style.width=(5+Math.random()*6)+'px';
        p.style.height=(8+Math.random()*10)+'px';
        layer.appendChild(p);
        setTimeout(function(){p.remove();},5600);
      })(i);
    }
  }
  // 点击庆典按钮：先放彩纸，再跳下载接口（资源由主站后台管理，链接现签不会过期）
  function downloadAnniversary(){
    celebrate();
    window.setTimeout(function(){ window.location.href='api.php?p=vcs/download'; }, 650);
  }
  document.getElementById('celebrateBtn').addEventListener('click',downloadAnniversary);

  // 上线倒计时：修改下面的日期即可调整发布时间（UTC+8）
  var launchDate = new Date('2026-12-15T00:00:00+08:00').getTime();
  function updateCountdown(){
    var diff = Math.max(0, launchDate - Date.now());
    var days = Math.floor(diff / 86400000);
    var hours = Math.floor((diff % 86400000) / 3600000);
    var minutes = Math.floor((diff % 3600000) / 60000);
    var seconds = Math.floor((diff % 60000) / 1000);
    var set = function(id, val){ var el = document.getElementById(id); if (el) el.textContent = String(val).padStart(2, '0'); };
    set('cd-days', days); set('cd-hours', hours); set('cd-minutes', minutes); set('cd-seconds', seconds);
    if (diff <= 0) {
      var note = document.querySelector('.countdown-note');
      if (note) note.textContent = '特别版本已正式发布 · 感谢等待';
    }
  }
  updateCountdown();
  setInterval(updateCountdown, 1000);

  // 分享预告
  var shareBtn = document.getElementById('shareBtn');
  if (shareBtn) shareBtn.addEventListener('click', async function(){
    var data = { title: 'VCS 20周年特别版 · 12月15日发布', text: 'Vice City 的霓虹即将再次点亮，一起期待 VCS 20 周年特别版！', url: location.href };
    try {
      if (navigator.share) {
        await navigator.share(data);
      } else if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(location.href);
        shareBtn.textContent = '链接已复制';
        setTimeout(function(){ shareBtn.innerHTML = '分享这份期待 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/></svg>'; }, 2200);
      } else {
        window.prompt('复制下面的链接分享给朋友：', location.href);
      }
    } catch (e) { /* 用户取消分享时忽略 */ }
  });

  // 迷你音乐播放器
  var audio = document.getElementById('bgm');
  var miniPlayer = document.getElementById('miniPlayer');
  var playBtn = document.getElementById('playerPlay');
  var muteBtn = document.getElementById('playerMute');
  var progress = document.getElementById('playerProgress');
  var currentEl = document.getElementById('playerCurrent');
  var durationEl = document.getElementById('playerDuration');
  audio.volume = 0.65;

  function formatTime(sec){
    if (!isFinite(sec) || sec < 0) return '00:00';
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }
  function setPlayIcon(playing){
    playBtn.innerHTML = playing
      ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM14 5h4v14h-4z"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
    playBtn.setAttribute('aria-label', playing ? '暂停音乐' : '播放音乐');
  }
  function togglePlay(){
    if (audio.paused) {
      audio.play().catch(function(){
        // 部分浏览器/无头环境会拒绝播放，但不代表文件损坏；保持可重试状态
        miniPlayer.classList.remove('error');
      });
    } else {
      audio.pause();
    }
  }
  playBtn.addEventListener('click', togglePlay);
  document.getElementById('playerDisc').addEventListener('click', togglePlay);
  audio.addEventListener('play', function(){ miniPlayer.classList.add('playing'); setPlayIcon(true); });
  audio.addEventListener('pause', function(){ miniPlayer.classList.remove('playing'); setPlayIcon(false); });
  audio.addEventListener('loadedmetadata', function(){
    durationEl.textContent = formatTime(audio.duration);
    if (audio.duration === Infinity) audio.currentTime = 1e101;
  });
  audio.addEventListener('durationchange', function(){ durationEl.textContent = formatTime(audio.duration); });
  audio.addEventListener('timeupdate', function(){
    var pct = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
    progress.value = pct;
    progress.style.setProperty('--progress', pct + '%');
    currentEl.textContent = formatTime(audio.currentTime);
  });
  audio.addEventListener('ended', function(){
    miniPlayer.classList.remove('playing');
    setPlayIcon(false);
    progress.value = 0;
    progress.style.setProperty('--progress', '0%');
    currentEl.textContent = '00:00';
  });
  audio.addEventListener('error', function(){ miniPlayer.classList.add('error'); setPlayIcon(false); });
  progress.addEventListener('input', function(){
    if (audio.duration) audio.currentTime = (Number(progress.value) / 100) * audio.duration;
    progress.style.setProperty('--progress', progress.value + '%');
  });
  muteBtn.addEventListener('click', function(){
    audio.muted = !audio.muted;
    muteBtn.innerHTML = audio.muted
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
    muteBtn.setAttribute('aria-label', audio.muted ? '取消静音' : '静音');
  });
})();

// 兜底：避免 IntersectionObserver 未触发时内容长期透明
setTimeout(function(){
  document.querySelectorAll('.reveal:not(.in)').forEach(function(el){ el.classList.add('in'); });
}, 2500);
