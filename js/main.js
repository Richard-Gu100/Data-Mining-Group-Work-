(() => {
  const header = document.querySelector('.site-header');
  const progress = document.getElementById('progressBar');
  const menuToggle = document.getElementById('menuToggle');
  const mobileNav = document.getElementById('mobileNav');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const updateScrollUI = () => {
    const y = window.scrollY;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    header.classList.toggle('scrolled', y > 24);
    progress.style.width = `${max > 0 ? (y / max) * 100 : 0}%`;
  };
  window.addEventListener('scroll', updateScrollUI, { passive: true });
  updateScrollUI();

  if ('IntersectionObserver' in window && !reduceMotion) {
    const observer = new IntersectionObserver((entries, obs) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          obs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -35px 0px' });
    document.querySelectorAll('.reveal').forEach(el => observer.observe(el));
  } else {
    document.querySelectorAll('.reveal').forEach(el => el.classList.add('is-visible'));
  }

  const closeMenu = () => {
    mobileNav.classList.remove('open');
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', '打开导航菜单');
  };
  menuToggle.addEventListener('click', () => {
    const open = menuToggle.getAttribute('aria-expanded') !== 'true';
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
    mobileNav.classList.toggle('open', open);
  });
  mobileNav.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });

  const cases = {
    early: {
      value: '47.4', title: '第 10 分钟启动',
      description: '相较于第 30 分钟启动，新增参与人数降幅提升 25.6 个百分点。',
      opacity: .16
    },
    baseline: {
      value: '21.8', title: '第 30 分钟启动',
      description: '505 条有回复的已证伪讨论中，3 个名额平均减少 0.84 名新增参与者。',
      opacity: .48
    },
    more: {
      value: '22.5', title: '第 30 分钟 · 5 个账号',
      description: '名额从 3 个增加到 5 个，降幅仅提升 0.7 个百分点，边际收益有限。',
      opacity: .38
    }
  };
  const number = document.getElementById('reductionNumber');
  const title = document.getElementById('interventionTitle');
  const description = document.getElementById('interventionDescription');
  document.querySelectorAll('.selector-button').forEach(button => {
    button.addEventListener('click', () => {
      const selected = cases[button.dataset.case];
      document.querySelectorAll('.selector-button').forEach(item => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      number.animate?.([{ opacity: .35, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 380, easing: 'cubic-bezier(.22,1,.36,1)' });
      number.innerHTML = `${selected.value}<span>%</span>`;
      title.textContent = selected.title;
      description.textContent = selected.description;
      document.querySelector('.flow-after').style.opacity = String(selected.opacity + .52);
    });
  });
})();
