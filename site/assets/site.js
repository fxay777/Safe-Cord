// BattleCord — site: sistema do visitante, botão de baixar, palavra que troca, menu do celular, página de download.
(function () {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── Qual sistema? ──────────────────────────────────────
  function detectOS() {
    const ua = navigator.userAgent || '';
    const plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    if (/android/i.test(ua)) return 'android';
    if (/iphone|ipad|ipod/i.test(ua) || (plat === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
    if (/win/i.test(plat) || /windows/i.test(ua)) return 'windows';
    if (/mac/i.test(plat) || /mac os/i.test(ua)) return 'mac';
    if (/linux/i.test(plat) || /linux/i.test(ua)) return /ubuntu|debian|mint/i.test(ua) ? 'deb' : 'linux';
    return 'windows';
  }
  const OS_NAME = { windows: 'Windows', mac: 'Mac', 'mac-intel': 'Mac', linux: 'Linux', deb: 'Linux', android: 'Android', ios: 'iPhone' };
  const os = detectOS();
  const formatSize = (b) => (b ? `${(b / 1048576).toFixed(0)} MB` : '');

  let downloads = null;
  const ready = fetch('/api/downloads', { cache: 'no-store' }).then((r) => r.json()).then((d) => { downloads = d; return d; }).catch(() => null);
  const find = (id) => downloads?.platforms?.find((p) => p.id === id);

  // Botões "Baixar": vão direto pro instalador do sistema; se não existe ainda, pra página de download
  const ICON_DL = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 19.5h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  ready.then(() => {
    document.querySelectorAll('[data-download-btn]').forEach((a) => {
      const pick = os === 'deb' ? find('deb') || find('linux') : find(os);
      if (pick?.available) {
        a.href = pick.url;
        a.innerHTML = `${ICON_DL}<span>Baixar pra ${OS_NAME[os]}</span>`;
        a.setAttribute('download', '');
      } else if (os === 'android' || os === 'ios') {
        a.href = '/app/';
        a.innerHTML = `<span>Abrir no navegador</span>`;
        // o botão do lado já era "Abrir no navegador": some pra não repetir
        a.parentElement?.querySelector('[data-browser-btn]')?.setAttribute('hidden', '');
      } else {
        a.href = '/download';
        a.innerHTML = `${ICON_DL}<span>Ver downloads</span>`;
      }
    });
    const meta = document.querySelector('[data-version]');
    if (meta && downloads?.version) meta.textContent = `Versão ${downloads.version} · Windows, Mac e Linux · grátis`;
    document.querySelectorAll('[data-contact]').forEach((el) => {
      if (downloads?.contactEmail) { el.innerHTML = `<a href="mailto:${downloads.contactEmail}">${downloads.contactEmail}</a>`; }
    });
  });

  // ── Palavra que troca no título (para pra quem pediu menos movimento) ──
  const slot = document.querySelector('[data-rotate]');
  if (slot && !reduceMotion) {
    const words = slot.dataset.rotate.split('|');
    const word = slot.querySelector('.word');
    let i = 0;
    setInterval(() => {
      i = (i + 1) % words.length;
      word.classList.add('out');
      slot.style.setProperty('--cord', '0');
      setTimeout(() => {
        word.textContent = words[i];
        word.classList.remove('out');
        slot.style.setProperty('--cord', '1');
      }, 280);
    }, 2600);
  }

  // ── Topo: borda ao rolar + menu do celular ──
  const nav = document.querySelector('.nav');
  if (nav) {
    const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    const btn = nav.querySelector('.menu-btn');
    btn?.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      btn.setAttribute('aria-expanded', String(open));
    });
  }

  // ── Página de download ──
  const main = document.querySelector('[data-dl-main]');
  if (main) {
    ready.then(() => {
      const params = new URLSearchParams(location.search);
      const missing = params.get('indisponivel');
      const primaryId = os === 'android' || os === 'ios' ? null : os;
      const primary = primaryId && (primaryId === 'deb' ? find('deb') || find('linux') : find(primaryId));
      const title = main.querySelector('[data-dl-title]');
      const info = main.querySelector('[data-dl-info]');
      const btn = main.querySelector('[data-dl-btn]');
      const hash = main.querySelector('[data-dl-hash]');
      if (!downloads) {
        title.textContent = 'Não deu pra carregar os downloads';
        info.textContent = 'Confira sua internet e recarregue a página. Enquanto isso, dá pra usar no navegador.';
        btn.href = '/app/'; btn.innerHTML = '<span>Abrir no navegador</span>';
      } else if (!primaryId) {
        title.textContent = `No ${OS_NAME[os]}, use pelo navegador`;
        info.textContent = 'O app pra celular ainda está a caminho. Pelo navegador você entra com a mesma conta e tudo funciona.';
        btn.href = '/app/'; btn.innerHTML = '<span>Abrir no navegador</span>';
      } else if (primary?.available) {
        title.textContent = `BattleCord pra ${OS_NAME[os]}`;
        info.textContent = `Versão ${primary.version} · ${formatSize(primary.size)} · ${primary.label}`;
        btn.href = primary.url; btn.setAttribute('download', ''); btn.innerHTML = `${ICON_DL}<span>Baixar pra ${OS_NAME[os]}</span>`;
        hash.hidden = false;
        hash.querySelector('code').textContent = primary.sha256;
        // Mac: não dá pra saber o chip pelo navegador — Apple Silicon na frente, Intel no link
        if (os === 'mac' && find('mac-intel')?.available) {
          const alt = main.querySelector('[data-dl-alt]');
          alt.hidden = false;
          alt.innerHTML = 'Mac com processador Intel (antes de 2020)? <a href="/download/mac-intel" download>Baixe a versão Intel</a>.';
        }
        const howto = main.querySelector('[data-dl-howto]');
        const steps = {
          windows: '<strong>Se o Windows avisar "O Windows protegeu o computador":</strong><ol><li>Clique em <b>Mais informações</b></li><li>Clique em <b>Executar assim mesmo</b></li></ol>O aviso aparece porque o BattleCord ainda é novo pro Windows. A instalação leva poucos segundos e o app abre sozinho.',
          mac: '<strong>Na primeira vez que abrir no Mac:</strong><ol><li>Abra o arquivo baixado e arraste o BattleCord pra pasta <b>Aplicativos</b></li><li>Em Aplicativos, clique com o botão direito no BattleCord e escolha <b>Abrir</b></li><li>Se ainda pedir, vá em <b>Ajustes do Sistema → Privacidade e Segurança</b> e clique em <b>Abrir mesmo assim</b></li></ol>',
          linux: '<strong>No Linux:</strong> marque o arquivo como executável (botão direito → Propriedades → Permitir executar) e abra com dois cliques.',
          deb: '<strong>No Ubuntu, Debian e Mint:</strong> abra o arquivo .deb pra instalar pela central de programas, ou rode <b>sudo apt install ./BattleCord-*.deb</b>.',
        }[primaryId];
        if (steps) { howto.hidden = false; howto.innerHTML = steps; }
      } else {
        title.textContent = `A versão pra ${OS_NAME[os]} está chegando`;
        info.textContent = 'Enquanto isso, use no navegador — mesma conta, mesmos servidores, nada se perde quando o app sair.';
        btn.href = '/app/'; btn.innerHTML = '<span>Abrir no navegador</span>';
      }
      if (missing) {
        const n = document.querySelector('[data-dl-missing]');
        const p = find(missing);
        n.hidden = false;
        n.textContent = `A versão ${p ? `pra ${p.label}` : 'que você escolheu'} ainda não está disponível. Escolha outra abaixo ou use no navegador.`;
      }
      const list = document.querySelector('[data-dl-list]');
      list.innerHTML = '';
      for (const p of downloads?.platforms || []) {
        const row = document.createElement('div');
        row.className = 'dl-row';
        row.innerHTML = `<div><strong>${p.label}</strong><span>${p.available ? `Versão ${p.version} · ${formatSize(p.size)}` : 'Em breve'}</span></div>`;
        if (p.available) {
          const a = document.createElement('a');
          a.className = 'btn btn-dark btn-sm'; a.href = p.url; a.setAttribute('download', '');
          a.innerHTML = `${ICON_DL}<span>Baixar</span>`;
          a.setAttribute('aria-label', `Baixar pra ${p.label}`);
          row.appendChild(a);
        } else {
          const s = document.createElement('span'); s.className = 'na'; row.appendChild(s);
        }
        list.appendChild(row);
      }
    });
  }
})();
