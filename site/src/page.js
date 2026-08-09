/*
 * Page behaviour.
 *
 * Five components, no framework and no dependencies — the page ships as one
 * self-contained file so it works identically on GitHub Pages and inside a
 * strict-CSP artifact host.
 *
 * OPERATIONS is injected by scripts/build-site.mjs from `etch ops --json`, for
 * the same reason the skills' reference.md is generated: a hand-written list of
 * capabilities is wrong within a week, and a page that lies about what the tool
 * does is worse than no page.
 */

/* ------------------------------------------------------------------ theme */

(() => {
  const root = document.documentElement;
  const button = document.querySelector('[data-theme-toggle]');
  if (!button) return;

  // No stored preference on first paint: the OS media query is already
  // driving the tokens, so read it rather than assuming light.
  const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

  button.addEventListener('click', () => {
    const current = root.dataset.theme ?? (systemDark() ? 'dark' : 'light');
    root.dataset.theme = current === 'dark' ? 'light' : 'dark';
  });
})();

/* ------------------------------------------------------- ref simulator */

/*
 * The three branches Etch can take before a write, made touchable.
 *
 * This is the whole product in one widget: an index alone is not an address,
 * because the document moves under you. The fingerprint is what makes the
 * address survive — or fail loudly when it cannot.
 */
(() => {
  const root = document.querySelector('[data-heal-sim]');
  if (!root) return;

  const DOC = 'keynote://B1F4-...-9A2';
  const initial = [
    { fp: '5c81a0f4', title: 'Ouverture' },
    { fp: '1d90b722', title: 'Chiffres du trimestre' },
    { fp: 'a7f3c210', title: 'Marge brute', target: true },
    { fp: 'e0472bb1', title: 'Prochaines étapes' },
  ];

  // The ref the caller captured at locate time, and still holds.
  const held = { index: 3, fp: 'a7f3c210' };

  let slides = initial.map((s) => ({ ...s }));

  const deck = root.querySelector('[data-sim-deck]');
  const heldOut = root.querySelector('[data-sim-held]');
  const verdictOut = root.querySelector('[data-sim-verdict]');
  const explainOut = root.querySelector('[data-sim-explain]');
  const jsonOut = root.querySelector('[data-sim-json]');

  function evaluate() {
    const at = slides[held.index - 1];
    if (at && at.fp === held.fp) {
      return { state: 'exact', index: held.index };
    }
    // ±3 around the remembered index, nearest first — the same radius the
    // runtime uses.
    for (let d = 1; d <= 3; d++) {
      for (const candidate of [held.index - d, held.index + d]) {
        const slide = slides[candidate - 1];
        if (slide && slide.fp === held.fp) return { state: 'healed', index: candidate };
      }
    }
    return { state: 'stale', index: null };
  }

  const COPY = {
    exact: {
      label: 'Écriture exacte',
      tone: 'text-numbers',
      explain: 'L\'empreinte correspond toujours. Etch écrit à cet index, sans rien vérifier de plus.',
      json: (r) => ({ ok: true, refHealed: false, slideIndex: r.index }),
    },
    healed: {
      label: 'Référence réparée',
      tone: 'text-keynote',
      explain:
        'La diapo a bougé mais son contenu est intact. Etch la retrouve à ±3 positions, écrit au bon endroit, et te rend le nouvel index — c\'est lui qui fait foi, pas celui que tu as demandé.',
      json: (r) => ({ ok: true, refHealed: true, slideIndex: r.index, previousIndex: held.index }),
    },
    stale: {
      label: 'Refus — rien n\'est écrit',
      tone: 'text-pages',
      explain:
        'Le contenu a changé : l\'empreinte ne correspond plus nulle part. Etch refuse plutôt que de deviner. Relance la localisation.',
      json: () => ({ ok: false, error: 'STALE_REF', written: 0 }),
    },
  };

  function render() {
    const result = evaluate();

    deck.replaceChildren(
      ...slides.map((slide, i) => {
        const li = document.createElement('li');
        const isTarget = slide.fp === held.fp;
        const isWrite = result.index === i + 1;
        li.className =
          'flex items-baseline gap-3 rounded-lg border px-3 py-2 text-[13px] transition-colors ' +
          (isWrite
            ? 'border-ink bg-ink/[0.04]'
            : isTarget
              ? 'border-rule'
              : 'border-transparent bg-plate/60');

        const idx = document.createElement('span');
        idx.className = 'ref tabnum w-6 shrink-0 text-muted';
        idx.textContent = String(i + 1);

        const title = document.createElement('span');
        title.className = 'flex-1 ' + (isWrite ? 'font-medium' : '');
        title.textContent = slide.title;

        const fp = document.createElement('span');
        fp.className = 'ref text-[11.5px] ' + (isTarget ? 'text-ink' : 'text-muted/70');
        fp.textContent = slide.fp;

        li.append(idx, title, fp);
        return li;
      }),
    );

    heldOut.textContent = `${DOC}/slide/${held.index}?v=${held.fp}`;

    const copy = COPY[result.state];
    verdictOut.className = `flex items-center gap-2 text-sm font-semibold ${copy.tone}`;
    verdictOut.textContent = copy.label;
    explainOut.textContent = copy.explain;
    jsonOut.textContent = JSON.stringify(copy.json(result), null, 2);
  }

  root.querySelectorAll('[data-sim-action]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.simAction;
      if (action === 'insert') {
        // Only ever shift by one, so repeated clicks walk the target out of
        // healing range — which is the point worth feeling.
        slides.splice(held.index - 1, 0, { fp: '3fb90c58', title: 'Diapo insérée' });
      } else if (action === 'edit') {
        const target = slides.find((s) => s.fp === held.fp);
        if (target) {
          target.fp = '9b2e17d0';
          target.title = 'Marge brute 2025 (réécrite)';
        }
      } else {
        slides = initial.map((s) => ({ ...s }));
      }
      render();
    });
  });

  render();
})();

/* ------------------------------------------------------ operations grid */

(() => {
  const grid = document.querySelector('[data-ops-grid]');
  if (!grid || typeof OPERATIONS === 'undefined') return;

  const empty = document.querySelector('[data-ops-empty]');
  const count = document.querySelector('[data-ops-count]');
  const search = document.querySelector('[data-ops-search]');

  const HUE = {
    pages: 'var(--color-pages)',
    numbers: 'var(--color-numbers)',
    keynote: 'var(--color-keynote)',
    shared: 'var(--color-rule)',
  };
  const APP_LABEL = { pages: 'Pages', numbers: 'Numbers', keynote: 'Keynote', shared: 'Documents' };
  const FAMILY_LABEL = { locate: 'localiser', mutate: 'modifier' };

  const state = { app: 'all', family: 'all', query: '' };

  function bindGroup(attribute, key) {
    const buttons = [...document.querySelectorAll(`[${attribute}]`)];
    buttons.forEach((button) => {
      button.addEventListener('click', () => {
        state[key] = button.getAttribute(attribute);
        buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
        render();
      });
    });
  }
  bindGroup('data-ops-app', 'app');
  bindGroup('data-ops-family', 'family');

  if (search) {
    search.addEventListener('input', () => {
      state.query = search.value.trim().toLowerCase();
      render();
    });
  }

  function render() {
    const matches = OPERATIONS.filter(
      (op) =>
        (state.app === 'all' || op.app === state.app) &&
        (state.family === 'all' || op.family === state.family) &&
        (state.query === '' ||
          op.id.toLowerCase().includes(state.query) ||
          op.title.toLowerCase().includes(state.query)),
    );

    grid.replaceChildren(
      ...matches.map((op) => {
        const card = document.createElement('article');
        card.className = 'op-card';
        card.style.setProperty('--op-hue', HUE[op.app]);

        const head = document.createElement('div');
        head.className = 'flex items-baseline gap-2';

        const id = document.createElement('code');
        id.className = 'ref text-[12.5px] font-medium';
        id.textContent = op.id;

        const family = document.createElement('span');
        family.className = 'marker ml-auto shrink-0';
        family.textContent = FAMILY_LABEL[op.family];

        head.append(id, family);

        const title = document.createElement('p');
        title.className = 'mt-1.5 text-[13.5px] leading-snug text-muted';
        title.textContent = op.title;

        card.append(head, title);
        return card;
      }),
    );

    const locate = matches.filter((op) => op.family === 'locate').length;
    count.textContent = `${matches.length} opération${matches.length > 1 ? 's' : ''} · ${locate} pour localiser · ${matches.length - locate} pour modifier`;
    empty.classList.toggle('hidden', matches.length > 0);
  }

  render();
})();

/* ------------------------------------------------------------- accordion */

(() => {
  const host = document.querySelector('[data-accordion]');
  if (!host) return;

  const ENTRIES = [
    {
      q: 'Pages ne sait rien créer',
      a: 'Ni zone de texte, ni tableau, ni forme — le `make` du dictionnaire échoue dans les deux langages. Les outils Pages modifient ce qui existe déjà. Seule exception : on peut ajouter des paragraphes, en exploitant le fait qu\'un saut de ligne scinde le paragraphe auquel on l\'affecte. Les nouveaux héritent alors du style de l\'ancre, parce qu\'ils en sont littéralement des morceaux.',
    },
    {
      q: 'Les tableaux de Pages ne sont pas ceux de Numbers',
      a: '`cells["A1"]` renvoie « Il est impossible d\'obtenir l\'objet », et l\'objet `range` ne répond pas non plus. Etch adresse donc les cellules par index linéaire et vérifie le nom obtenu avant chaque écriture, plutôt que de faire confiance à son propre calcul — sinon une cellule fusionnée décale tout en silence.',
    },
    {
      q: 'Numbers ne trie que sur une seule colonne',
      a: 'Le paramètre `by` de la commande `sort` est typé `column`, pas une liste : passer un tableau échoue en -1700. Il n\'y a pas de tri multi-critères dans l\'interface de script. Et une fusion ne peut pas traverser une bande d\'en-tête — Etch le vérifie avant et nomme la cause, au lieu de laisser remonter un -10000 opaque.',
    },
    {
      q: 'Les formules s\'écrivent en anglais et se relisent traduites',
      a: 'On envoie `=SUM(B2:B9)`, on relit `=SOMME(B2:B9)` sur une machine française. La propriété `formula` est en lecture seule : c\'est en écrivant la formule comme texte dans `value` qu\'on la pose. Conséquence directe : une recherche dans les formules doit chercher le nom traduit.',
    },
    {
      q: 'La mise en forme est presque hors de portée',
      a: 'Le texte n\'expose que police, corps et couleur. Pas de gras, pas d\'italique, pas d\'alignement, pas de styles, pas de niveaux de puces. Réécrire un paragraphe aplatit donc sa mise en forme interne, et l\'automatisation ne peut pas la remettre. Etch le dit avant d\'écrire plutôt que de faire semblant.',
    },
    {
      q: 'Les graphiques sont en écriture seule',
      a: '`add chart` de Keynote est le seul chemin de création de graphique dans tout iWork — et ses données ne peuvent être ni relues ni modifiées ensuite. Pour en changer un, il faut le supprimer et le refaire. La commande est en plus pilotée par l\'interface : elle dessine sur la diapo *courante* en ignorant sa cible, donc Etch fixe la diapo courante avant, puis vérifie où le graphique a atterri.',
    },
    {
      q: 'Il n\'y a pas de dry-run',
      a: 'iWork enregistre en continu : toute modification par Apple Event marque le document et il sera écrit sur disque sans appel à `save`. Etch refuse donc de modifier un document déjà modifié sans confirmation explicite, rend la valeur qu\'il écrase, et la consigne dans un journal. ⌘Z dans l\'app reste le vrai filet — et seulement tant que le document reste ouvert.',
    },
    {
      q: 'Une boîte de dialogue gèle tout',
      a: 'Un panneau d\'ouverture ou d\'enregistrement ouvert dans une app iWork bloque **tous** ses Apple Events, indéfiniment. Aucun timeout Apple Event n\'en sort. C\'est pour ça que les échéances d\'Etch sont appliquées par mise à mort du processus `osascript` — SIGTERM, puis SIGKILL — et pas par le mécanisme d\'Apple.',
    },
    {
      q: 'Les messages d\'erreur sont traduits',
      a: 'Sur une machine française, un -1728 arrive sous la forme « Il est impossible d\'obtenir l\'objet. » Faire correspondre du texte d\'erreur serait donc faux dès qu\'on change de langue. Etch ne classe que sur le code numérique final.',
    },
    {
      q: 'Une référence meurt à la fermeture du document',
      a: 'Les trois apps attribuent un nouvel identifiant à chaque ouverture. Une ref vaut pour la durée de vie du document ouvert, pas au-delà. Après une fermeture-réouverture, il faut relister.',
    },
  ];

  host.replaceChildren(
    ...ENTRIES.map((entry, i) => {
      const item = document.createElement('div');
      item.className = 'acc-item';
      item.dataset.open = 'false';

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'acc-trigger';
      button.setAttribute('aria-expanded', 'false');
      button.id = `acc-t-${i}`;
      button.setAttribute('aria-controls', `acc-p-${i}`);

      const mark = document.createElement('span');
      mark.className = 'marker shrink-0 pt-1';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = 'limite';

      const label = document.createElement('span');
      label.className = 'font-display text-lg font-semibold';
      label.textContent = entry.q;

      const chevron = document.createElement('span');
      chevron.className = 'ml-auto shrink-0 text-muted transition-transform duration-200';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.textContent = '＋';

      button.append(mark, label, chevron);

      const panel = document.createElement('div');
      panel.className = 'acc-panel';
      panel.id = `acc-p-${i}`;
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-labelledby', button.id);

      const inner = document.createElement('div');
      const text = document.createElement('p');
      text.className = 'max-w-[72ch] px-5 pb-5 text-[14.5px] leading-relaxed text-muted';
      // Backticks in the copy mark identifiers; render them as real code spans.
      text.innerHTML = entry.a
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/`([^`]+)`/g, '<code class="ref text-[0.9em] text-ink">$1</code>');
      inner.append(text);
      panel.append(inner);

      button.addEventListener('click', () => {
        const open = item.dataset.open === 'true';
        item.dataset.open = String(!open);
        button.setAttribute('aria-expanded', String(!open));
        chevron.textContent = open ? '＋' : '−';
      });

      item.append(button, panel);
      return item;
    }),
  );
})();

/* ------------------------------------------------------- terminal replay */

(() => {
  const out = document.querySelector('[data-terminal-replay]');
  if (!out) return;

  const LINES = [
    '✓ Environnement        macOS, Node et iWork conformes.',
    '✓ Clé API locale       Clé générée.',
    '✓ Permissions macOS    Automatisation accordée pour 3 app(s).',
    '✓ Connexion au compte  Comptes vérifiés.',
    '✓ Paquet plugin        Plugin Claude Code / Codex généré.',
    '✓ Claude Code          Plugin installé au niveau utilisateur.',
    '✓ Claude Desktop       Installation proposée.',
    '✓ Codex                Skills et serveur MCP configurés.',
    '✓ Commande `etch`      Fonction shell installée.',
    '✓ Vérification         34 opérations · MCP connecté',
  ];

  const paint = (n) => {
    out.replaceChildren(
      ...LINES.slice(0, n).map((line) => {
        const row = document.createElement('div');
        const mark = document.createElement('span');
        mark.className = 'text-numbers';
        mark.textContent = '✓ ';
        row.append(mark, document.createTextNode(line.slice(2)));
        return row;
      }),
    );
  };

  // Reduced motion gets the finished state, not a slower animation.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    paint(LINES.length);
    return;
  }

  paint(0);
  let shown = 0;
  let timer = null;

  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting) || timer) return;
      timer = setInterval(() => {
        paint(++shown);
        if (shown >= LINES.length) {
          clearInterval(timer);
          observer.disconnect();
        }
      }, 210);
    },
    { threshold: 0.35 },
  );
  observer.observe(out);
})();

/* ------------------------------------------------------------ copy buttons */

(() => {
  document.querySelectorAll('[data-copy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const label = button.textContent;
      try {
        await navigator.clipboard.writeText(button.dataset.copy);
        button.textContent = 'Copié';
      } catch {
        button.textContent = 'Échec';
      }
      setTimeout(() => {
        button.textContent = label;
      }, 1600);
    });
  });
})();
