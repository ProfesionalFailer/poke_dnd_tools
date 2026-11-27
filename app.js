let currentPokemon = null;

// -----------------------------------------------------------------------------
// CONFIGURAZIONE E RIFERIMENTI DOM
// -----------------------------------------------------------------------------
const btnLoad = document.getElementById('btn-load');
const loadingMsg = document.getElementById('loading-msg');
const displayCard = document.getElementById('display-card');
const savedListContainer = document.getElementById('saved-list');

const pokeNameInput = document.getElementById('poke-name');
const enemyNameInput = document.getElementById('enemy-name');

const formSelectorContainer = document.getElementById('form-selector-container');
const formSelector = document.getElementById('form-selector');

const SAVE_KEY = 'dnd_poke_saves';

// -----------------------------------------------------------------------------
// FAKEMON
// -----------------------------------------------------------------------------
const fakemons = {
    slowish: {
        id: 6767,
        name: 'Slowish',
        display_name: 'Slowish',
        type: ['Acqua', 'Folletto'],
        base_stats: { hp: 100, atk: 60, def: 70, spa: 100, spd: 130, spe: 30 },
        base_xp: 172,
        growth_rate: 'medio-veloce',
        sprite: 'sprites/unown.webp'
    }
};

async function getFakemon(species, level, nature = null, xp = 0) {
    const key = String(species).trim().toLowerCase();
    const definition = fakemons[key];

    if (!definition) {
        throw new Error(`Fakemon non trovato: ${species}`);
    }

    const pokemon = new Pokemon(level, nature);
    Object.assign(pokemon, definition);

    pokemon.species_id = null;
    pokemon.species_name = definition.name;
    pokemon.form_name = null;
    pokemon.sprite_url = definition.sprite;
    pokemon.sprite_fallback = null;

    pokemon.levelUp(xp);
    return pokemon;
}

function isFakemon(species) {
    return Object.prototype.hasOwnProperty.call(
        fakemons,
        String(species).trim().toLowerCase()
    );
}

async function createPokemon(species, level, nature = null, xp = 0) {
    if (isFakemon(species)) {
        return getFakemon(species, level, nature, xp);
    }

    return Pokemon.create(species, level, nature, xp);
}

// -----------------------------------------------------------------------------
// INIZIALIZZAZIONE
// -----------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {

    // Register custom Pokémon before autocomplete initialization.
    Object.entries(fakemons).forEach(([slug, pokemon]) => {
        PokemonCatalog.addFakemon({
            id: pokemon.id,
            slug: slug,
            name: pokemon.display_name || pokemon.name
        });
    });

    renderSavedList();

    PokemonCatalog.ensureLoaded().catch(error => {
        console.warn('Precaricamento catalogo Pokémon non riuscito:', error);
    });

    const pokeSuggestions = document.getElementById('poke-name-suggestions');
    const enemySuggestions = document.getElementById('enemy-name-suggestions');

    PokemonCatalog.attachAutocomplete(pokeNameInput, pokeSuggestions);
    PokemonCatalog.attachAutocomplete(enemyNameInput, enemySuggestions);

});

// -----------------------------------------------------------------------------
// SELETTORE FORME
// -----------------------------------------------------------------------------

if (formSelector) {
    formSelector.addEventListener('change', async () => {
        if (!currentPokemon || !currentPokemon.species_id) return;

        const selectedSlug = formSelector.value;
        if (!selectedSlug || selectedSlug === currentPokemon.name) return;

        const customName = document.getElementById('custom-save-name').value;

        await loadPokemonToDashboard(
            selectedSlug,
            currentPokemon.level,
            currentPokemon.nature,
            currentPokemon.current_xp,
            customName
        );
    });
}

// -----------------------------------------------------------------------------
// CARICAMENTO POKÉMON
// -----------------------------------------------------------------------------

btnLoad.addEventListener('click', async () => {
    const nameId = pokeNameInput.dataset.selectedSlug || pokeNameInput.value.trim();
    const level = Number.parseInt(document.getElementById('poke-level').value, 10);
    const nature = document.getElementById('poke-nature').value.trim() || null;
    const xp = Number.parseInt(document.getElementById('poke-xp').value, 10) || 0;

    if (!nameId) {
        return alert('Per favore, inserisci una specie o un ID Pokémon.');
    }

    if (!Number.isInteger(level) || level < 1 || level > 100) {
        return alert('Il livello deve essere compreso tra 1 e 100.');
    }

    if (xp < 0) {
        return alert('I PE iniziali non possono essere negativi.');
    }

    if (nature && !NatureUtils.checkValid(nature)) {
        return alert('Natura inserita non valida.');
    }

    await loadPokemonToDashboard(nameId, level, nature, xp);
});

async function loadPokemonToDashboard(species, level, nature, xp, customName = '') {
    try {
        loadingMsg.classList.remove('hidden');
        btnLoad.disabled = true;

        currentPokemon = await createPokemon(species, level, nature, xp);

        document.getElementById('custom-save-name').value = customName;
        updateUI();
        displayCard.classList.remove('hidden');
    } catch (error) {
        console.error(error);
        alert('Errore nel caricamento del Pokémon. Verifica la connessione o il nome/ID.');
    } finally {
        loadingMsg.classList.add('hidden');
        btnLoad.disabled = false;
    }
}

// -----------------------------------------------------------------------------
// ESPERIENZA
// -----------------------------------------------------------------------------

document.getElementById('btn-add-xp').addEventListener('click', () => {
    if (!currentPokemon) return;

    const rawXp = Number.parseInt(document.getElementById('add-raw-xp').value, 10);
    if (!Number.isInteger(rawXp) || rawXp <= 0) return;

    currentPokemon.levelUp(rawXp);
    updateUI();
    document.getElementById('add-raw-xp').value = '';
});

document.getElementById('btn-defeat').addEventListener('click', async () => {
    if (!currentPokemon) return;

    const enemyName = enemyNameInput.dataset.selectedSlug || enemyNameInput.value.trim();
    const enemyLevel = Number.parseInt(document.getElementById('enemy-level').value, 10);

    if (!enemyName || !Number.isInteger(enemyLevel) || enemyLevel < 1 || enemyLevel > 100) {
        return alert('Inserisci il nome e un livello valido (1-100) per il nemico.');
    }

    const btn = document.getElementById('btn-defeat');

    try {
        btn.disabled = true;
        btn.innerText = 'Calcolo...';

        const enemy = await createPokemon(enemyName, enemyLevel);
        const gainedXp = enemy.given_xp;

        alert(`Hai sconfitto ${enemy.display_name || enemy.name}! Ottenuti ${gainedXp} PE.`);

        currentPokemon.levelUp(gainedXp);
        updateUI();

        enemyNameInput.value = '';
        delete enemyNameInput.dataset.selectedSlug;
        document.getElementById('enemy-level').value = '';
    } catch (error) {
        console.error(error);
        alert('Impossibile caricare i dati del Pokémon nemico. Verifica il nome.');
    } finally {
        btn.disabled = false;
        btn.innerText = 'Sconfiggi e Ottieni PE';
    }
});

// -----------------------------------------------------------------------------
// SALVATAGGI PARTY
// -----------------------------------------------------------------------------

document.getElementById('btn-save-poke').addEventListener('click', () => {
    if (!currentPokemon) return;

    const customName = document.getElementById('custom-save-name').value.trim();

    if (!customName) {
        return alert('Devi inserire un nome personalizzato per salvare il Pokémon.');
    }

    const saves = getSaves();

    saves[customName] = {
        species: currentPokemon.name,
        displayName: currentPokemon.display_name || currentPokemon.name,
        level: currentPokemon.level,
        xp: currentPokemon.current_xp,
        nature: currentPokemon.nature
    };

    localStorage.setItem(SAVE_KEY, JSON.stringify(saves));

    alert(`${customName} è stato salvato/aggiornato con successo!`);
    renderSavedList();
});

function getSaves() {
    try {
        const raw = localStorage.getItem(SAVE_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch (error) {
        console.error('Impossibile leggere i salvataggi:', error);
        return {};
    }
}

function renderSavedList() {
    const saves = getSaves();
    const keys = Object.keys(saves);

    if (keys.length === 0) {
        savedListContainer.innerHTML = '<p>Nessun Pokémon salvato al momento.</p>';
        return;
    }

    savedListContainer.innerHTML = '';

    keys.forEach(name => {
        const data = saves[name];
        const label = data.displayName || data.species || 'Pokémon';

        const itemDiv = document.createElement('div');
        itemDiv.className = 'saved-item';

        const infoDiv = document.createElement('div');
        infoDiv.className = 'saved-info';

        const nameElement = document.createElement('strong');
        nameElement.textContent = name;

        const detailsElement = document.createElement('span');
        detailsElement.textContent = `${label} - Lvl: ${data.level} | PE: ${data.xp}`;

        infoDiv.append(nameElement, detailsElement);

        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'saved-actions';

        const loadButton = document.createElement('button');
        loadButton.className = 'btn-load-saved';
        loadButton.textContent = 'Carica';
        loadButton.addEventListener('click', () => window.loadSaved(name));

        const editButton = document.createElement('button');
        editButton.className = 'btn-edit-saved';
        editButton.textContent = 'DM Edit';
        editButton.addEventListener('click', () => window.editSaved(name));

        const deleteButton = document.createElement('button');
        deleteButton.className = 'btn-delete-saved';
        deleteButton.textContent = 'X';
        deleteButton.setAttribute('aria-label', `Elimina ${name}`);
        deleteButton.addEventListener('click', () => window.deleteSaved(name));

        actionsDiv.append(loadButton, editButton, deleteButton);
        itemDiv.append(infoDiv, actionsDiv);
        savedListContainer.appendChild(itemDiv);
    });
}

// -----------------------------------------------------------------------------
// FUNZIONI GLOBALI SALVATAGGI
// -----------------------------------------------------------------------------

window.loadSaved = function(name) {
    const data = getSaves()[name];

    if (data) {
        loadPokemonToDashboard(
            data.species,
            data.level,
            data.nature || null,
            data.xp || 0,
            name
        );
    }
};

window.editSaved = function(name) {
    const saves = getSaves();

    if (!saves[name]) return;

    const newLevel = prompt(
        `Inserisci il nuovo LIVELLO per ${name}:`,
        saves[name].level
    );

    if (newLevel === null) return;

    const newXp = prompt(
        `Inserisci i nuovi PUNTI ESPERIENZA (attuali) per ${name}:`,
        saves[name].xp
    );

    if (newXp === null) return;

    const parsedLevel = Number.parseInt(newLevel, 10);
    const parsedXp = Number.parseInt(newXp, 10);

    if (
        !Number.isInteger(parsedLevel) ||
        !Number.isInteger(parsedXp) ||
        parsedLevel < 1 ||
        parsedLevel > 100 ||
        parsedXp < 0
    ) {
        return alert('Valori non validi. Modifica annullata.');
    }

    saves[name].level = parsedLevel;
    saves[name].xp = parsedXp;

    localStorage.setItem(SAVE_KEY, JSON.stringify(saves));
    renderSavedList();

    if (currentPokemon && document.getElementById('custom-save-name').value === name) {
        window.loadSaved(name);
    }
};

window.deleteSaved = function(name) {
    if (!confirm(`Sei sicuro di voler eliminare ${name} dal party?`)) return;

    const saves = getSaves();
    delete saves[name];

    localStorage.setItem(SAVE_KEY, JSON.stringify(saves));
    renderSavedList();
};

// -----------------------------------------------------------------------------
// AUTOCOMPLETE: NAVIGAZIONE DA TASTIERA
// -----------------------------------------------------------------------------

function enableAutocompleteKeyboard(input, list) {
    if (!input || !list) return;

    let activeIndex = -1;

    function getSuggestions() {
        return Array.from(list.children).filter(item =>
            item.offsetParent !== null
        );
    }

    function highlight(items) {
        items.forEach((item, index) => {
            const active = index === activeIndex;

            item.classList.toggle('active', active);
            item.setAttribute('aria-selected', String(active));
        });

        if (items[activeIndex]) {
            items[activeIndex].scrollIntoView({ block: 'nearest' });
        }
    }

    input.addEventListener('keydown', event => {
        const items = getSuggestions();

        if (event.key === 'ArrowDown') {
            if (!items.length) return;

            event.preventDefault();
            activeIndex = (activeIndex + 1) % items.length;
            highlight(items);

        } else if (event.key === 'ArrowUp') {
            if (!items.length) return;

            event.preventDefault();
            activeIndex = activeIndex <= 0 ? items.length - 1 : activeIndex - 1;
            highlight(items);

        } else if (event.key === 'Enter') {
            if (activeIndex >= 0 && items[activeIndex]) {
                event.preventDefault();
                items[activeIndex].click();

                activeIndex = -1;
                highlight(items);
            }

        } else if (event.key === 'Escape') {
            list.classList.add('hidden');
            activeIndex = -1;
            highlight(items);

        } else if (event.key === 'Tab') {
            activeIndex = -1;
            highlight(items);
        }
    });

    input.addEventListener('input', () => {
        delete input.dataset.selectedSlug;
        activeIndex = -1;
    });

    const observer = new MutationObserver(() => {
        activeIndex = -1;
    });

    observer.observe(list, { childList: true });
}

// -----------------------------------------------------------------------------
// AGGIORNAMENTO INTERFACCIA
// -----------------------------------------------------------------------------

function updateUI() {
    const pokemon = currentPokemon;

    document.getElementById('display-name').innerText =
        pokemon.display_name || pokemon.name;

    document.getElementById('display-level').innerText = pokemon.level;

    const natureObj = pokemon.nature
        ? NatureUtils.getNature(pokemon.nature)
        : null;

    document.getElementById('display-nature').innerText =
        natureObj ? natureObj.it : 'Neutra';

    // Selettore forme: i Fakemon non appartengono al catalogo PokéAPI.
    if (formSelector && formSelectorContainer) {
        let forms = [];

        if (pokemon.species_id && typeof PokemonCatalog !== 'undefined') {
            forms = PokemonCatalog.getSpeciesForms(pokemon.species_id) || [];
        }

        if (forms.length > 1) {
            formSelector.innerHTML = '';

            forms.forEach(form => {
                const option = document.createElement('option');
                option.value = form.slug;
                option.textContent = form.formIt || form.formEn || 'Standard';
                option.selected = form.slug === pokemon.name;
                formSelector.appendChild(option);
            });

            formSelectorContainer.classList.remove('hidden');
        } else {
            formSelectorContainer.classList.add('hidden');
            formSelector.innerHTML = '';
        }
    }

    // Sprite: prima lo sprite specifico, poi il fallback PokéAPI.
    const spriteImg = document.getElementById('poke-sprite');

    spriteImg.onerror = () => {
        if (
            pokemon.sprite_fallback &&
            spriteImg.src !== pokemon.sprite_fallback
        ) {
            spriteImg.src = pokemon.sprite_fallback;

        } else if (
            !pokemon.sprite_fallback &&
            pokemon.id &&
            spriteImg.src !== getSpriteUrl(pokemon.id)
        ) {
            spriteImg.src = getSpriteUrl(pokemon.id);
        }
    };

    spriteImg.src =
        pokemon.sprite ||
        pokemon.sprite_url ||
        getSpriteUrl(pokemon.species_id || pokemon.id);

    // Tipi
    const typesContainer = document.getElementById('display-types');
    typesContainer.innerHTML = '';

    (pokemon.type || []).forEach(type => {
        const span = document.createElement('span');
        span.className = `type-badge type-${String(type).toLowerCase()}`;
        span.innerText = type;
        typesContainer.appendChild(span);
    });

    // Esperienza
    document.getElementById('current-xp').innerText = pokemon.current_xp;
    document.getElementById('xp-to-next').innerText = pokemon.xp_to_level;

    document.getElementById('total-xp').innerText =
        (pokemon.total_xp || 0) + pokemon.current_xp;

    const xpPercent = pokemon.level === 100
        ? 100
        : (pokemon.xp_to_level > 0
            ? (pokemon.current_xp / pokemon.xp_to_level) * 100
            : 0);

    document.getElementById('xp-fill').style.width =
        `${Math.min(100, Math.max(0, xpPercent))}%`;

    // Statistiche
    const tbody = document.getElementById('stats-body');
    tbody.innerHTML = '';

    const statNames = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

    statNames.forEach(stat => {
        const row = document.createElement('tr');

        const nameCell = document.createElement('td');
        nameCell.style.fontWeight = 'bold';
        nameCell.innerText = stat.toUpperCase();

        const baseCell = document.createElement('td');
        baseCell.innerText = pokemon.base_stats[stat];

        const calculatedCell = document.createElement('td');
        calculatedCell.innerText = pokemon.stats[stat];

        const dndCell = document.createElement('td');
        const dndValue = pokemon.dnd_stats[stat];

        dndCell.innerText =
            (stat === 'atk' || stat === 'spa') && dndValue > 0
                ? `+${dndValue}`
                : dndValue;

        row.append(nameCell, baseCell, calculatedCell, dndCell);
        tbody.appendChild(row);
    });

    document.getElementById('display-tile').innerText =
        pokemon.tile ? pokemon.tile : 'N/D';
}