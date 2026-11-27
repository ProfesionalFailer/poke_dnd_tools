const PokemonCatalog = (() => {
    const CACHE_KEY = 'pokeapi_bilingual_forms_v2';
    const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 giorni
    const GRAPHQL_URL = 'https://graphql.pokeapi.co/v1beta2';

    const COSMETIC_SUFFIXES = [
        '-cap', '-cosplay', '-rock-star', '-belle', '-pop-star',
        '-phd', '-libre', '-totem', '-totem-alola', '-starter'
    ];

    const REGION_LABELS = {
        alola: { en: 'Alolan Form', it: 'Forma di Alola', prefixEn: 'Alolan', suffixIt: 'di Alola' },
        galar: { en: 'Galarian Form', it: 'Forma di Galar', prefixEn: 'Galarian', suffixIt: 'di Galar' },
        hisui: { en: 'Hisuian Form', it: 'Forma di Hisui', prefixEn: 'Hisuian', suffixIt: 'di Hisui' },
        paldea: { en: 'Paldean Form', it: 'Forma di Paldea', prefixEn: 'Paldean', suffixIt: 'di Paldea' }
    };

    const DEFAULT_FORM_SLUGS = new Set([
        'deoxys-normal', 'wormadam-plant', 'giratina-altered', 'shaymin-land',
        'basculin-red-striped', 'darmanitan-standard', 'tornadus-incarnate',
        'thundurus-incarnate', 'landorus-incarnate', 'keldeo-ordinary',
        'meloetta-aria', 'meowstic-male', 'aegislash-shield', 'pumpkaboo-average',
        'gourgeist-average', 'zygarde-50', 'oricorio-baile', 'lycanroc-midday',
        'wishiwashi-solo', 'minior-red-meteor', 'mimikyu-disguised', 'toxtricity-amped',
        'eiscue-ice', 'indeedee-male', 'morpeko-full-belly', 'urshifu-single-strike',
        'basculegion-male', 'enamorus-incarnate', 'oinkologne-male',
        'maushold-family-of-four', 'squawkabilly-green-plumage', 'palafin-zero',
        'tatsugiri-curly', 'dudunsparce-two-segment'
    ]);

    let entries = [];
    let baseEntries = [];
    let customEntries = new Map();


    let catalogLoaded = false;

    let bySlug = new Map();
    let bySpeciesId = new Map();
    let loadPromise = null;
    let loadError = null;

    function normalizeText(str) {
        if (!str) return '';
        return String(str)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/['’.:]/g, '')
            .replace(/[-_]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function isCosmeticSlug(slug) {
        return COSMETIC_SUFFIXES.some(suffix => slug.endsWith(suffix));
    }

    function statsSignature(stats) {
        return (stats || []).map(s => s.base_stat).join(',');
    }

    function typesSignature(types) {
        return (types || []).map(t => t.type_id).sort((a, b) => a - b).join(',');
    }

    function titleCase(str) {
        return str
            .split(/[\s-]+/)
            .filter(Boolean)
            .map(w => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
    }
    
    function buildFormLabels(speciesEn, speciesIt, pokeSlug, isDefault, formInfo) {
        if (isDefault) {
            return {
                enName: speciesEn,
                itName: speciesIt,
                formEn: null,
                formIt: null,
                displayLabel: speciesIt
            };
        }

        const formNames = formInfo?.pokemonformnames || [];
        const apiFormEn = formNames.find(n => n.language_id === 9)?.name || '';
        const apiFormIt = formNames.find(n => n.language_id === 8)?.name || '';

        const rawSuffix = formInfo?.form_name || pokeSlug.replace(/^[^-]+-/, '');
        const regionKey = Object.keys(REGION_LABELS).find(
            r => rawSuffix === r || rawSuffix.startsWith(`${r}-`)
        );

        const formEn = apiFormEn || (regionKey ? REGION_LABELS[regionKey].en : titleCase(rawSuffix));
        const formIt = apiFormIt || (regionKey ? REGION_LABELS[regionKey].it : formEn);

        const enName = regionKey && rawSuffix === regionKey
            ? `${REGION_LABELS[regionKey].prefixEn} ${speciesEn}`
            : `${speciesEn} (${formEn})`;

        const itName = regionKey && rawSuffix === regionKey
            ? `${speciesIt} ${REGION_LABELS[regionKey].suffixIt}`
            : `${speciesIt} (${formIt})`;

        return { enName, itName, formEn, formIt, displayLabel: itName };
    }

    function indexEntries(rawList) {
        baseEntries = rawList;

        const combinedEntries = [
            ...baseEntries,
            ...customEntries.values()
        ];

        entries = combinedEntries.map(item => {
            const searchTokens = [
                item.slug,
                item.enName,
                item.itName,
                item.speciesEn,
                item.speciesIt,
                item.formEn,
                item.formIt,
                String(item.speciesId ?? ''),
                String(item.id ?? '')
            ]
                .filter(Boolean)
                .map(normalizeText);

            return {
                ...item,
                searchTokens: [...new Set(searchTokens)]
            };
        });

        bySlug = new Map();
        bySpeciesId = new Map();

        for (const entry of entries) {
            bySlug.set(entry.slug, entry);

            if (entry.speciesId != null) {
                if (!bySpeciesId.has(entry.speciesId)) {
                    bySpeciesId.set(entry.speciesId, []);
                }

                bySpeciesId.get(entry.speciesId).push(entry);
            }
        }
    }

    function addFakemon(definition) {
        if (!definition || !definition.slug || !definition.name) {
            throw new Error('Fakemon: slug e name sono obbligatori.');
        }

        const slug = String(definition.slug).toLowerCase().trim();

        const entry = {
            id: definition.id ?? null,
            speciesId: definition.speciesId ?? null,

            slug,
            isDefault: true,

            speciesEn: definition.name,
            speciesIt: definition.name,

            enName: definition.name,
            itName: definition.name,

            formEn: null,
            formIt: null,

            displayLabel: `${definition.name} (Fakemon)`,

            isFakemon: true
        };

        customEntries.set(slug, entry);

        // Rebuild the indexes without losing official Pokémon.
        indexEntries(baseEntries);

        return entry;
    }
    
    async function fetchFromGraphQL() {
        const query = `
            query AllPokemonForms {
                pokemonspecies(order_by: {id: asc}) {
                    id
                    name
                    pokemonspeciesnames(where: {language_id: {_in: [8, 9]}}) {
                        language_id
                        name
                    }
                    pokemons(order_by: {id: asc}) {
                        id
                        name
                        is_default
                        base_experience
                        pokemonstats(order_by: {stat_id: asc}) {
                            base_stat
                        }
                        pokemontypes(order_by: {slot: asc}) {
                            type_id
                        }
                        pokemonforms(limit: 1) {
                            name
                            pokemonformnames(where: {language_id: {_in: [8, 9]}}) {
                                language_id
                                name
                            }
                        }
                    }
                }
            }
        `;

        const res = await fetch(GRAPHQL_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query })
        });
        if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`);
        const json = await res.json();
        if (json.errors || !json.data?.pokemonspecies) {
            console.error('Dettaglio errori GraphQL:', json.errors || json);
            throw new Error('Risposta GraphQL non valida');
        }

        const result = [];
        for (const sp of json.data.pokemonspecies) {
            const names = sp.pokemonspeciesnames || [];
            const speciesEn = names.find(n => n.language_id === 9)?.name || titleCase(sp.name);
            const speciesIt = names.find(n => n.language_id === 8)?.name || speciesEn;

            const pokes = sp.pokemons || [];
            const defaultPoke = pokes.find(p => p.is_default) || pokes[0];
            if (!defaultPoke) continue;

            const defStats = statsSignature(defaultPoke.pokemonstats);
            const defTypes = typesSignature(defaultPoke.pokemontypes);
            const defXp = defaultPoke.base_experience;

            for (const p of pokes) {
                if (!p.is_default) {
                    if (isCosmeticSlug(p.name)) continue;
                    const sameStats = statsSignature(p.pokemonstats) === defStats;
                    const sameTypes = typesSignature(p.pokemontypes) === defTypes;
                    const sameXp = p.base_experience === defXp;
                    if (sameStats && sameTypes && sameXp) continue;
                }

                const formInfo = p.pokemonforms?.[0] || null;
                const labels = buildFormLabels(speciesEn, speciesIt, p.name, p.is_default, formInfo);

                result.push({
                    id: p.id,
                    speciesId: sp.id,
                    slug: p.name,
                    isDefault: p.is_default,
                    speciesEn,
                    speciesIt,
                    enName: labels.enName,
                    itName: labels.itName,
                    formEn: labels.formEn,
                    formIt: labels.formIt,
                    displayLabel: labels.displayLabel
                });
            }
        }
        return result;
    }

    async function fetchFallbackRest() {
        const res = await fetch('https://pokeapi.co/api/v2/pokemon?limit=2000');
        if (!res.ok) throw new Error(`REST HTTP ${res.status}`);
        const data = await res.json();
        return data.results
            .filter(p => !isCosmeticSlug(p.name))
            .map((p, idx) => {
                const isDefaultForm = !p.name.includes('-') || DEFAULT_FORM_SLUGS.has(p.name);
                const baseSlug = DEFAULT_FORM_SLUGS.has(p.name)
                    ? p.name.split('-')[0]
                    : p.name;
                const label = titleCase(baseSlug);

                return {
                    id: idx + 1,
                    speciesId: idx + 1,
                    slug: p.name, // Keep 'deoxys-normal' so PokéAPI fetch succeeds
                    isDefault: isDefaultForm,
                    speciesEn: label,
                    speciesIt: label,
                    enName: label,
                    itName: label,
                    formEn: null,
                    formIt: null,
                    displayLabel: label
                };
            });
    }

    async function ensureLoaded() {
        if (catalogLoaded) return entries;
        if (loadPromise) return loadPromise;

        loadPromise = (async () => {
            loadError = null;
            try {
                const cachedRaw = localStorage.getItem(CACHE_KEY);
                if (cachedRaw) {
                    const cached = JSON.parse(cachedRaw);
                    if (cached.timestamp && (Date.now() - cached.timestamp) < CACHE_TTL_MS && Array.isArray(cached.data)) {
                        indexEntries(cached.data);
                        return entries;
                    }
                }
            } catch (_) { /* Ignora errori localStorage */ }

            try {
                const list = await fetchFromGraphQL();
                indexEntries(list);
                try {
                    localStorage.setItem(CACHE_KEY, JSON.stringify({ timestamp: Date.now(), data: list }));
                } catch (_) { /* Quota localStorage piena */ }
                return entries;
            } catch (err) {
                console.warn('GraphQL PokéAPI non disponibile, uso fallback REST:', err);
                try {
                    const fallback = await fetchFallbackRest();
                    indexEntries(fallback);
                    return entries;
                } catch (err2) {
                    loadError = err2;
                    loadPromise = null;
                    throw err2;
                }
            }
        })();

        return loadPromise;
    }

    function search(rawQuery, limit = 12) {
        const q = normalizeText(rawQuery);
        if (!q || entries.length === 0) return [];

        const isNumeric = /^\d+$/.test(q);
        const scored = [];

        for (const entry of entries) {
            let score = 0;

            if (isNumeric) {
                if (String(entry.speciesId) === q || String(entry.id) === q) {
                    score = entry.isDefault ? 100 : 95;
                } else if (String(entry.speciesId).startsWith(q)) {
                    score = entry.isDefault ? 60 : 55;
                }
            } else {
                for (const token of entry.searchTokens) {
                    if (token === q) {
                        score = Math.max(score, 100);
                    } else if (token.startsWith(q)) {
                        score = Math.max(score, 80);
                    } else if (token.includes(` ${q}`)) {
                        score = Math.max(score, 65);
                    } else if (token.includes(q)) {
                        score = Math.max(score, 45);
                    }
                }
                if (score > 0 && entry.isDefault) score += 2;
            }

            if (score > 0) scored.push({ entry, score });
        }

        scored.sort((a, b) => b.score - a.score || a.entry.speciesId - b.entry.speciesId || a.entry.id - b.entry.id);
        return scored.slice(0, limit).map(s => s.entry);
    }

    async function resolveIdentifier(input) {
        const raw = String(input).trim();
        if (!raw) return raw;
        if (/^\d+$/.test(raw)) return raw;

        try {
            await ensureLoaded();
        } catch (_) {
            return raw.toLowerCase().replace(/\s+/g, '-');
        }

        const lower = raw.toLowerCase();
        if (bySlug.has(lower)) return lower;

        const norm = normalizeText(raw);
        const exact = entries.find(e => e.searchTokens.includes(norm));
        if (exact) return exact.slug;

        const best = search(raw, 1);
        if (best.length > 0) return best[0].slug;

        return lower.replace(/\s+/g, '-');
    }

    function getSpeciesForms(speciesId) {
        return bySpeciesId.get(speciesId) || [];
    }

    function getFormMetadata(slug, speciesData) {
        const found = bySlug.get(slug);
        if (found) {
            return {
                displayName: found.itName || found.displayLabel,
                formName: found.formIt || found.formEn || null
            };
        }

        const itSpeciesName = speciesData?.names?.find(n => n.language?.name === 'it')?.name;
        return {
            displayName: itSpeciesName || speciesData?.name || slug,
            formName: null
        };
    }

    function attachAutocomplete(inputEl, dropdownEl, onSelect) {
        let activeIndex = -1;
        let currentResults = [];
        let debounceTimer = null;

        function close() {
            dropdownEl.classList.add('hidden');
            dropdownEl.innerHTML = '';
            activeIndex = -1;
            currentResults = [];
        }

        function selectItem(entry) {
            inputEl.value = entry.displayLabel;
            inputEl.dataset.selectedSlug = entry.slug;
            close();
            if (typeof onSelect === 'function') onSelect(entry);
        }

        function render(items, stateMessage = null) {
            dropdownEl.innerHTML = '';
            activeIndex = -1;

            if (stateMessage) {
                const div = document.createElement('div');
                div.className = 'autocomplete-status';
                div.textContent = stateMessage;
                dropdownEl.appendChild(div);
                dropdownEl.classList.remove('hidden');
                return;
            }

            if (items.length === 0) {
                const div = document.createElement('div');
                div.className = 'autocomplete-status';
                div.textContent = 'Nessun Pokémon trovato.';
                dropdownEl.appendChild(div);
                dropdownEl.classList.remove('hidden');
                return;
            }

            currentResults = items;
            items.forEach((entry, idx) => {
                const div = document.createElement('div');
                div.className = 'autocomplete-item';
                div.setAttribute('role', 'option');
                div.dataset.index = idx;

                const mainSpan = document.createElement('span');
                mainSpan.className = 'ac-name';
                mainSpan.textContent = entry.displayLabel;

                div.appendChild(mainSpan);

                div.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    selectItem(entry);
                });

                dropdownEl.appendChild(div);
            });

            dropdownEl.classList.remove('hidden');
        }

        function updateActive(newIndex) {
            const nodes = dropdownEl.querySelectorAll('.autocomplete-item');
            if (!nodes.length) return;
            if (newIndex < 0) newIndex = nodes.length - 1;
            if (newIndex >= nodes.length) newIndex = 0;

            nodes.forEach(n => n.classList.remove('active'));
            nodes[newIndex].classList.add('active');
            nodes[newIndex].scrollIntoView({ block: 'nearest' });
            activeIndex = newIndex;
        }

        inputEl.addEventListener('input', () => {
            delete inputEl.dataset.selectedSlug;
            const query = inputEl.value.trim();

            clearTimeout(debounceTimer);
            if (!query) {
                close();
                return;
            }

            debounceTimer = setTimeout(async () => {
                if (entries.length === 0) {
                    render([], 'Caricamento elenco Pokémon...');
                    try {
                        await ensureLoaded();
                    } catch (_) {
                        render([], 'Errore nel caricamento suggerimenti.');
                        return;
                    }
                }
                const matches = search(inputEl.value.trim());
                render(matches);
            }, 150);
        });

        inputEl.addEventListener('keydown', (e) => {
            if (dropdownEl.classList.contains('hidden')) return;

            if (e.key === 'ArrowDown') {
                e.preventDefault();
                updateActive(activeIndex + 1);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                updateActive(activeIndex - 1);
            } else if (e.key === 'Enter' && activeIndex >= 0 && currentResults[activeIndex]) {
                e.preventDefault();
                selectItem(currentResults[activeIndex]);
            } else if (e.key === 'Escape') {
                close();
            }
        });

        document.addEventListener('click', (e) => {
            if (!inputEl.contains(e.target) && !dropdownEl.contains(e.target)) {
                close();
            }
        });
    }

    return {
        ensureLoaded,
        search,
        resolveIdentifier,
        getSpeciesForms,
        getFormMetadata,
        attachAutocomplete,
        addFakemon
    };
})();