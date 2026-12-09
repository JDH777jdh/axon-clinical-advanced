
(() => {
  const toggle = document.querySelector('.menu-toggle');
  const nav = document.querySelector('.nav-links');
  const back = document.querySelector('.back-top');
  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    });
    nav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
      nav.classList.remove('open'); toggle.setAttribute('aria-expanded','false');
    }));
  }
  document.querySelectorAll('[data-nav-dropdown]').forEach(drop => {
    const btn = drop.querySelector('.nav-dropdown-toggle');
    btn?.addEventListener('click', () => {
      const open = drop.classList.toggle('open');
      btn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', e => {
      if (!drop.contains(e.target)) { drop.classList.remove('open'); btn?.setAttribute('aria-expanded','false'); }
    });
  });
  document.querySelectorAll('.language-switcher').forEach(details => {
    document.addEventListener('click', e => { if (!details.contains(e.target)) details.open = false; });
  });
  if (back) {
    window.addEventListener('scroll', () => back.classList.toggle('show', window.scrollY > 450), {passive:true});
    back.addEventListener('click', () => window.scrollTo({top:0,behavior:'smooth'}));
  }

  // YouTube: cards are stacked in index.html; only the most-visible player may autoplay.
  // The player is muted on automatic start and paused when it leaves the viewport.
  const videoFrames = Array.from(document.querySelectorAll('iframe.youtube-observed[data-video-id]'));
  if (videoFrames.length) {
    const youtubeHost = 'https://www.youtube-nocookie.com';
    const records = new Map(videoFrames.map(frame => [frame, {
      frame,
      card: frame.closest('.video-card') || frame,
      player: null,
      ready: false,
      ratio: 0,
      ended: false
    }]));
    let activeFrame = null;
    let apiPromise = null;

    const pauseRecord = record => {
      if (record?.player && record.ready) {
        try { record.player.pauseVideo(); } catch (_) {}
      }
    };

    const playRecord = record => {
      if (!record?.player || !record.ready || record.ended) return;
      try {
        record.player.mute();
        record.player.playVideo();
      } catch (_) {}
    };

    const loadYouTubeAPI = () => {
      if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
      if (apiPromise) return apiPromise;

      apiPromise = new Promise((resolve, reject) => {
        const previousCallback = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          if (typeof previousCallback === 'function') previousCallback();
          if (window.YT && window.YT.Player) resolve(window.YT);
          else reject(new Error('YouTube IFrame API no disponible'));
        };

        let script = document.querySelector('script[data-axon-youtube-api]');
        if (!script) {
          script = document.createElement('script');
          script.src = 'https://www.youtube.com/iframe_api';
          script.async = true;
          script.dataset.axonYoutubeApi = 'true';
          script.onerror = () => reject(new Error('No se pudo cargar YouTube IFrame API'));
          document.head.appendChild(script);
        }
      });
      return apiPromise;
    };

    const initialisePlayer = async frame => {
      const record = records.get(frame);
      if (!record || record.initialising || record.player) return;
      record.initialising = true;

      try {
        const YT = await loadYouTubeAPI();
        const videoId = frame.dataset.videoId;
        const origin = encodeURIComponent(window.location.origin);
        frame.src = `${youtubeHost}/embed/${videoId}?enablejsapi=1&origin=${origin}&playsinline=1&autoplay=0&controls=1&rel=0`;

        record.player = new YT.Player(frame, {
          host: youtubeHost,
          playerVars: {
            autoplay: 0,
            controls: 1,
            rel: 0,
            playsinline: 1,
            enablejsapi: 1
          },
          events: {
            onReady: event => {
              record.player = event.target;
              record.ready = true;
              event.target.mute();
              if (activeFrame === frame) playRecord(record);
              else pauseRecord(record);
            },
            onStateChange: event => {
              if (!window.YT) return;
              if (event.data === window.YT.PlayerState.PLAYING) {
                // Also enforce one-at-a-time playback when the visitor presses Play manually.
                records.forEach(otherRecord => {
                  if (otherRecord.frame !== frame) pauseRecord(otherRecord);
                });
                activeFrame = frame;
              }
              if (event.data === window.YT.PlayerState.ENDED) record.ended = true;
            },
            onError: () => {
              record.ready = false;
            }
          }
        });
      } catch (_) {
        // If the API is blocked, leave a standard YouTube embed available for manual playback.
        const videoId = frame.dataset.videoId;
        const origin = encodeURIComponent(window.location.origin);
        frame.src = `${youtubeHost}/embed/${videoId}?playsinline=1&autoplay=0&controls=1&rel=0&origin=${origin}`;
      }
    };

    const chooseActivePlayer = () => {
      const ranked = Array.from(records.values()).sort((a, b) => b.ratio - a.ratio);
      const best = ranked[0];
      const current = activeFrame ? records.get(activeFrame) : null;
      let next = null;

      // Keep the current video while it remains meaningfully visible, unless another
      // player is substantially more visible. This prevents rapid switching at boundaries.
      if (current && current.ratio >= 0.22) {
        next = current;
        if (best && best.frame !== activeFrame && best.ratio >= 0.58 && best.ratio >= current.ratio + 0.18) {
          next = best;
        }
      } else if (best && best.ratio >= 0.58) {
        next = best;
      }

      if (next?.frame !== activeFrame) {
        if (current) pauseRecord(current);
        activeFrame = next ? next.frame : null;
        if (activeFrame) playRecord(next);
      } else if (next) {
        playRecord(next);
      }
    };

    if ('IntersectionObserver' in window) {
      const videoObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          const frame = entry.target.querySelector('iframe.youtube-observed[data-video-id]');
          if (!frame) return;
          const record = records.get(frame);
          if (!record) return;
          record.ratio = entry.isIntersecting ? entry.intersectionRatio : 0;
          if (record.ratio >= 0.12) initialisePlayer(frame);
        });
        chooseActivePlayer();
      }, { threshold: [0, 0.12, 0.22, 0.4, 0.58, 0.75, 1] });

      records.forEach(record => videoObserver.observe(record.card));
    } else {
      // Older-browser fallback: videos remain usable with manual YouTube controls.
      records.forEach(record => {
        const origin = encodeURIComponent(window.location.origin);
        record.frame.src = `${youtubeHost}/embed/${record.frame.dataset.videoId}?playsinline=1&autoplay=0&controls=1&rel=0&origin=${origin}`;
      });
    }
  }

  // Static until a secure receiving endpoint is connected.
  const form = document.getElementById('contactForm');
  if (form) {
    const type = document.getElementById('contactType');
    const orgField = document.getElementById('organizationField');
    const orgInput = orgField?.querySelector('input');
    const status = document.getElementById('formStatus');
    const institutional = new Set(['Institución de salud','Empresa o proveedor tecnológico','Universidad o centro de investigación','Organismo público','Organización / ONG']);
    const updateOrganization = () => {
      const required = institutional.has(type?.value || '');
      if (orgInput) orgInput.required = required;
      if (orgField) orgField.classList.toggle('required-field', required);
    };
    type?.addEventListener('change', updateOrganization);
    const params = new URLSearchParams(window.location.search);
    if (params.get('tipo') === 'colaboracion') {
      const topic = form.querySelector('[name="topic"]');
      if (topic) topic.value = 'Alianzas y colaboración estratégica';
    }
    updateOrganization();
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      if (status) {
        status.textContent = 'Los campos están completos, pero el mensaje aún no se ha enviado. Falta conectar este formulario a un servicio de recepción seguro de AXON. No cierres esta página como confirmación de envío.';
        status.classList.remove('success');
        status.classList.add('warning');
      }
    });
  }
})();
