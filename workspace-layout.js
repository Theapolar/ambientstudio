/* Studio information architecture.
 * Moves the existing, already-wired controls into outcome-oriented sections.
 * appendChild preserves all event listeners and live Web Audio state.
 */
(function () {
    const workspace = document.getElementById('studio-workspace');
    const heading = workspace?.querySelector('.workspace-heading');
    if (!workspace || !heading) return;

    function section(kicker, title, description, id) {
        const node = document.createElement('section');
        node.id = id;
        node.className = 'workspace-section';
        node.innerHTML = `
            <header class="section-heading">
                <span class="section-number" aria-hidden="true"></span>
                <div>
                    <span class="eyebrow">${kicker}</span>
                    <h2>${title}</h2>
                    <p>${description}</p>
                </div>
            </header>
            <div class="section-content"></div>`;
        return node;
    }

    function append(sectionNode, id) {
        const item = document.getElementById(id);
        if (item) sectionNode.querySelector('.section-content').appendChild(item);
    }

    const narration = section(
        'Optional voice', 'Add narration',
        'If your session includes spoken guidance, add it here and choose how gently the soundscape moves beneath it.',
        'workspace-narration'
    );
    append(narration, 'card-narration');

    const soundscape = section(
        'Soundscape', 'Build your soundscape',
        'Preview your session, then balance nature, atmosphere, melody and the background pad.',
        'workspace-soundscape'
    );
    append(soundscape, 'studio-transport');

    // One consistent row of secondary actions under the primary Play button.
    const secondary = document.createElement('div');
    secondary.className = 'transport-secondary';
    ['drift-btn', 'shuffle-btn'].forEach((id) => {
        const button = document.getElementById(id);
        if (button) secondary.appendChild(button);
    });
    const variationButton = document.createElement('button');
    variationButton.id = 'curated-variation-btn';
    variationButton.type = 'button';
    variationButton.className = secondary.querySelector('#shuffle-btn')?.className || '';
    variationButton.textContent = 'Another curated mix';
    variationButton.title = 'Uses only sounds chosen for this session and feeling';
    secondary.appendChild(variationButton);
    soundscape.querySelector('.section-content').appendChild(secondary);
    document.getElementById('studio-shuffle')?.remove();
    append(soundscape, 'soundscape-layers');

    const moments = section(
        'Session moments', 'Add rhythm, bells and meditation tones',
        'Optional details for pacing the experience. Leave them off for a simple, spacious mix.',
        'workspace-moments'
    );
    const momentGrid = document.createElement('div');
    momentGrid.className = 'moment-grid';
    moments.querySelector('.section-content').appendChild(momentGrid);
    ['card-pulse', 'card-bells', 'card-entrainment'].forEach((id) => {
        const card = document.getElementById(id);
        if (card) momentGrid.appendChild(card);
    });

    const output = section(
        'Finish', 'Save and export your session',
        'Keep the sound as a reusable recipe or render a finished audio file.',
        'workspace-output'
    );
    append(output, 'studio-exports');

    // Attach the sections before any enhancement pass below: the moved controls
    // are only reachable via document.getElementById once they are back in the document.
    [soundscape, narration, moments, output].forEach((node) => workspace.appendChild(node));

    // Each slot shows only its current sound; the full library opens on demand.
    function collapseSoundPicker(slotId) {
        const select = document.getElementById(`library-select-${slotId}`);
        const list = document.getElementById(`library-list-${slotId}`);
        const drop = document.getElementById(`file-${slotId}`)?.closest('label');
        if (!select || !list || !drop) return;

        const picker = document.createElement('details');
        picker.className = 'sound-picker';
        picker.innerHTML = `
            <summary>
                <span class="sound-picker-current">No sound selected</span>
                <span class="sound-picker-cta" aria-hidden="true">Change</span>
            </summary>`;
        list.before(picker);

        const body = document.createElement('div');
        body.className = 'sound-picker-body';
        picker.appendChild(body);
        const tags = slotId === 3 ? document.getElementById('spark-tags') : null;
        if (tags) body.appendChild(tags);
        body.appendChild(list);
        const upload = document.createElement('div');
        upload.className = 'sound-picker-upload';
        upload.appendChild(drop);
        body.appendChild(upload);

        const current = picker.querySelector('.sound-picker-current');
        function refresh() {
            const name = select.value ? select.options[select.selectedIndex]?.textContent : '';
            current.textContent = name || 'No sound selected';
            picker.classList.toggle('has-sound', Boolean(name));
        }
        select.addEventListener('change', () => {
            refresh();
            picker.open = false;
        });
        refresh();
    }
    [1, 2, 3].forEach(collapseSoundPicker);

    // Harmonizer is a specialist control; keep it out of the everyday flow.
    const harmonizerRow = document.getElementById('harmonizer-mode')?.closest('.field-row');
    const harmonizerBadge = document.getElementById('harmonizer-badge');
    const sparkPicker = document.querySelector('#card-3 .sound-picker');
    // The !contains check matters: if a selector above ever widens to an ancestor
    // of the insertion point, .after() throws HierarchyRequestError and takes the
    // whole enhancement pass down with it. Skipping beats decapitating the studio.
    if (harmonizerRow && sparkPicker && !harmonizerRow.contains(sparkPicker)) {
        const advanced = document.createElement('details');
        advanced.className = 'advanced-controls';
        advanced.innerHTML = '<summary>Harmonizer</summary>';
        advanced.appendChild(harmonizerRow);
        if (harmonizerBadge) advanced.appendChild(harmonizerBadge);
        sparkPicker.after(advanced);
    }

    // Optional cards collapse to a title + On/Off row until they're needed.
    function collapsibleMoment(cardId, isOn, watch) {
        const card = document.getElementById(cardId);
        if (!card) return;
        const wrapper = document.createElement('details');
        wrapper.className = 'moment-card';
        const title = card.querySelector('h3');
        wrapper.innerHTML = `
            <summary>
                <span class="moment-title">${title ? title.textContent : ''}</span>
                <span class="moment-status">Off</span>
            </summary>`;
        card.replaceWith(wrapper);
        wrapper.appendChild(card);
        if (title) title.hidden = true;
        card.querySelectorAll('.eyebrow').forEach((eyebrow) => { eyebrow.hidden = true; });

        const status = wrapper.querySelector('.moment-status');
        function refresh() {
            const on = isOn();
            status.textContent = on ? 'On' : 'Off';
            wrapper.classList.toggle('is-on', on);
        }
        watch.forEach(([id, event]) => {
            document.getElementById(id)?.addEventListener(event, () => setTimeout(refresh, 0));
        });
        wrapper.addEventListener('toggle', refresh);
        refresh();
    }
    collapsibleMoment('card-pulse',
        () => document.getElementById('pulse-toggle')?.textContent.trim() === 'Pulse Active',
        [['pulse-toggle', 'click']]);
    collapsibleMoment('card-bells',
        () => document.getElementById('bell-start')?.checked
            || document.getElementById('bell-end')?.checked
            || document.getElementById('bell-interval')?.value !== '0',
        [['bell-start', 'change'], ['bell-end', 'change'], ['bell-interval', 'change']]);
    collapsibleMoment('card-entrainment',
        () => document.getElementById('entrain-mode')?.value !== 'off',
        [['entrain-mode', 'change']]);

    const consoleBox = document.getElementById('console-box');
    if (consoleBox) {
        const details = document.createElement('details');
        details.className = 'status-details';
        details.innerHTML = '<summary>Studio status</summary>';
        details.appendChild(consoleBox);
        workspace.appendChild(details);
    }

    // The pad's synthesis controls should not compete with sound and level.
    const padCard = document.getElementById('card-synth');
    const timbre = document.getElementById('synth-timbre');
    const padControls = timbre?.closest('.field-list');
    const padLevel = document.getElementById('vol-synth')?.closest('.space-y-2');
    if (padCard && padControls && padLevel && !padControls.contains(padLevel)) {
        const advanced = document.createElement('details');
        advanced.className = 'advanced-controls';
        advanced.innerHTML = '<summary>Pad settings</summary>';
        advanced.appendChild(padControls);
        padCard.insertBefore(advanced, padLevel);
    }

    // Add accessible navigation for long tablet/desktop sessions.
    const nav = document.createElement('nav');
    nav.className = 'workspace-nav';
    nav.setAttribute('aria-label', 'Studio sections');
    nav.innerHTML = `
        <a href="#workspace-soundscape">Soundscape</a>
        <a href="#workspace-narration">Optional voice</a>
        <a href="#workspace-moments">Session moments</a>
        <a href="#workspace-output">Export</a>`;
    heading.after(nav);

    // Mini transport in the sticky nav so the mix stays controllable anywhere on the page.
    const masterPlay = document.getElementById('master-play');
    const playText = document.getElementById('play-btn-text');
    if (masterPlay && playText) {
        const navPlay = document.createElement('button');
        navPlay.type = 'button';
        navPlay.className = 'nav-play';
        navPlay.setAttribute('aria-label', 'Play or pause the soundstage');
        navPlay.textContent = '▶';
        navPlay.addEventListener('click', () => masterPlay.click());
        nav.prepend(navPlay);
        const sync = () => {
            const playing = playText.textContent.includes('Pause');
            navPlay.textContent = playing ? '❚❚' : '▶';
            navPlay.classList.toggle('is-playing', playing);
        };
        new MutationObserver(sync).observe(playText, { childList: true, characterData: true, subtree: true });
        sync();
    }
})();
