/* Home page intro video. Loaded with `defer`.
   Nothing of the video is fetched before the visitor asks for it: the poster
   loads when the section comes near, the video itself on Play. It never starts
   by itself. Without script the browser's own player controls are there. */
(function () {
  var section = document.getElementById('watch');
  if (!section) return;
  var video = section.querySelector('video');
  var play = section.querySelector('.watch-play');
  var end = section.querySelector('.watch-end');
  var again = section.querySelector('.watch-again');

  video.controls = false;
  play.hidden = false;

  /* The files are served by the app under /brand. If the poster is not there,
     the whole section goes, rather than leaving an empty frame. */
  function giveUp() { section.hidden = true; }

  function loadPoster() {
    var img = new Image();
    img.onload = function () { video.poster = img.src; };
    img.onerror = giveUp;
    img.src = video.dataset.poster;
  }
  if (typeof IntersectionObserver === 'function') {
    var near = new IntersectionObserver(function (entries) {
      if (!entries.some(function (e) { return e.isIntersecting; })) return;
      near.disconnect();
      loadPoster();
    }, { rootMargin: '600px 0px' });
    near.observe(section);
  } else loadPoster();

  function start() {
    play.hidden = true;
    end.hidden = true;
    video.controls = true;
    video.tabIndex = 0;
    if (video.error) video.load();
    video.currentTime = 0;
    video.focus({ preventScroll: true });
    var started = video.play();
    /* Playback refused: the native controls are showing, so Play is still there. */
    if (started && started.catch) started.catch(function () {});
  }
  play.addEventListener('click', start);
  again.addEventListener('click', start);
  /* A lost connection brings the Play button back, for another try. */
  video.addEventListener('error', function () {
    video.controls = false;
    play.hidden = false;
  });

  /* The last seconds show a drawn "Book your free trial" button; put a real one there. */
  video.addEventListener('ended', function () {
    var hadFocus = document.activeElement === video;
    if (document.fullscreenElement === video && document.exitFullscreen) document.exitFullscreen();
    video.controls = false;
    video.removeAttribute('tabindex');
    end.hidden = false;
    if (hadFocus) end.querySelector('a').focus({ preventScroll: true });
  });
})();
