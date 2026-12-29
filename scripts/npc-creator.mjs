// Criador de PNJ do Lancer - ApplicationV2 Native Implementation
// Módulo Independente: lancer-npc-creator

import { LcpImportDialog } from "./lcp-import-dialog.mjs";
import { registerV3LcpShim } from "./v3-lcp-shim.mjs";

class NpcCreatorApp extends foundry.applications.api.ApplicationV2 {
    constructor(options = {}) {
        super(options);
        this.classes = [];
        this.templates = [];
        this.features = [];

        this.selectedRoleFilter = "Todos";
        this.selectedClassLid = null;
        this.selectedTier = 1;
        this.selectedTemplateLids = [];
        this.checkedOptionalLids = [];
    }

    static DEFAULT_OPTIONS = {
        tag: "div",
        id: "npc-creator-app",
        classes: ["npc-creator-app-window"],
        position: { width: 1200, height: 800 },
        window: {
            title: "LANCER_NPC_CREATOR.AppTitle"
        }
    };

    _replaceHTML(result, content, options) {
        content.replaceChildren(result);
    }

    async loadCompendiums(forceReload = false) {
        if (!forceReload && this.classes.length > 0) return;

        console.log("Lancer NPC Creator | Buscando classes, modelos e características em todos os compêndios...");

        const classMap = new Map();
        const templateMap = new Map();
        const featureMap = new Map();

        // Compêndios prioritários conhecidos
        const priorityPacks = [
            "lancer-npc-creator.custom-npc-features",
            "world.npc-items",
            "lancer-npcs-basico.npc-features"
        ];

        // Obter todos os pacotes de itens registrados no jogo
        const itemPacks = Array.from(game.packs.values()).filter(p => p.metadata.type === "Item");

        // Ordenar colocando pacotes customizados e de mundo em prioridade sobre pacotes do sistema
        itemPacks.sort((a, b) => {
            const aPrio = priorityPacks.includes(a.collection) ? 2 : (a.metadata.packageType === "world" ? 1 : 0);
            const bPrio = priorityPacks.includes(b.collection) ? 2 : (b.metadata.packageType === "world" ? 1 : 0);
            return bPrio - aPrio;
        });

        for (const pack of itemPacks) {
            try {
                const index = await pack.getIndex({ fields: ["system.lid", "type"] });
                const hasNpcContent = index.some(i => ["npc_class", "npc_template", "npc_feature"].includes(i.type));
                if (!hasNpcContent) continue;

                console.log(`Lancer NPC Creator | Carregando itens de: ${pack.collection}`);
                const docs = await pack.getDocuments();
                for (const doc of docs) {
                    const lid = doc.system?.lid || doc._id;
                    if (doc.type === "npc_class") {
                        if (!classMap.has(lid) || pack.collection === "lancer-npc-creator.custom-npc-features") {
                            classMap.set(lid, doc);
                        }
                    } else if (doc.type === "npc_template") {
                        if (!templateMap.has(lid) || pack.collection === "lancer-npc-creator.custom-npc-features") {
                            templateMap.set(lid, doc);
                        }
                    } else if (doc.type === "npc_feature") {
                        if (!featureMap.has(lid) || pack.collection === "lancer-npc-creator.custom-npc-features") {
                            featureMap.set(lid, doc);
                        }
                    }
                }
            } catch (err) {
                console.warn(`Lancer NPC Creator | Erro ao carregar compêndio ${pack.collection}:`, err);
            }
        }

        this.classes = Array.from(classMap.values()).sort((a, b) => a.name.localeCompare(b.name));
        this.templates = Array.from(templateMap.values()).sort((a, b) => a.name.localeCompare(b.name));
        this.features = Array.from(featureMap.values()).sort((a, b) => a.name.localeCompare(b.name));

        if (this.classes.length === 0) {
            ui.notifications.error(game.i18n.localize("LANCER_NPC_CREATOR.ErrorNoClasses"));
        } else {
            console.log(`Lancer NPC Creator | Sucesso ao inicializar. Encontrados: ${this.classes.length} classes, ${this.templates.length} templates, ${this.features.length} características.`);
        }
    }

    async reloadCompendiums() {
        this.classes = [];
        this.templates = [];
        this.features = [];
        await this.loadCompendiums(true);
        if (this.classes.length > 0 && !this.classes.some(c => c.system.lid === this.selectedClassLid)) {
            this.selectedClassLid = this.classes[0].system.lid;
        }
        this.render({ force: true });
    }

    async _renderHTML(context, options) {
        if (this.classes.length === 0) {
            await this.loadCompendiums();
        }

        if (!this.selectedClassLid && this.classes.length > 0) {
            this.selectedClassLid = this.classes[0].system.lid;
        }

        const container = document.createElement("div");
        container.className = "npc-creator-app";

        this._renderAppContent(container);

        return container;
    }

    _renderAppContent(container) {
        // Salvar posições de rolagem antes de atualizar
        const configPanel = container.querySelector('.creator-config-panel');
        const previewPanel = container.querySelector('.creator-preview-panel');
        const scrollPositions = {
            config: configPanel ? configPanel.scrollTop : 0,
            preview: previewPanel ? previewPanel.scrollTop : 0
        };

        container.innerHTML = "";

        // Filtrar as classes com base na função selecionada (role)
        let filteredClasses = this.classes;
        if (this.selectedRoleFilter && this.selectedRoleFilter !== "Todos") {
            filteredClasses = this.classes.filter(c => c.system.role === this.selectedRoleFilter);
        }

        // Se a classe atualmente selecionada não estiver na lista filtrada, troca para a primeira disponível
        if (filteredClasses.length > 0 && !filteredClasses.some(c => c.system.lid === this.selectedClassLid)) {
            this.selectedClassLid = filteredClasses[0].system.lid;
        }

        const selectedClass = filteredClasses.find(c => c.system.lid === this.selectedClassLid) || this.classes.find(c => c.system.lid === this.selectedClassLid);

        // 1. Calcular estatísticas dinâmicas
        const tierIndex = this.selectedTier - 1;
        const baseStats = selectedClass?.system?.base_stats?.[tierIndex]
            ? { ...selectedClass.system.base_stats[tierIndex] }
            : {};

        let stats = { ...baseStats };

        // Compilar características ativas
        const activeFeatures = [];

        // Habilidades básicas da classe
        if (selectedClass?.system?.base_features) {
            selectedClass.system.base_features.forEach(lid => {
                const feat = this.features.find(f => f.system.lid === lid);
                if (feat) activeFeatures.push(feat);
            });
        }

        // Habilidades básicas dos modelos selecionados
        this.selectedTemplateLids.forEach(tLid => {
            const template = this.templates.find(t => t.system.lid === tLid);
            if (template) {
                template.system.base_features.forEach(lid => {
                    const feat = this.features.find(f => f.system.lid === lid);
                    if (feat) activeFeatures.push(feat);
                });
            }
        });

        // Habilidades opcionais selecionadas
        this.checkedOptionalLids.forEach(lid => {
            const feat = this.features.find(f => f.system.lid === lid);
            if (feat && !activeFeatures.includes(feat)) {
                activeFeatures.push(feat);
            }
        });

        const normalizeStatKey = (key) => {
            const k = String(key || "").trim().toLowerCase();
            if (k === "evade") return "evasion";
            if (k === "sensor") return "sensor_range";
            if (k === "heat_cap") return "heatcap";
            if (k === "agility") return "agi";
            if (k === "systems") return "sys";
            if (k === "engineering") return "eng";
            if (k === "sizes") return "size";
            return k;
        };

        const resolveTierStatValue = (rawVal) => {
            if (rawVal === null || rawVal === undefined) return NaN;
            if (Array.isArray(rawVal)) {
                const picked = rawVal[tierIndex] !== undefined ? rawVal[tierIndex] : rawVal[0];
                return Number(picked);
            }
            if (typeof rawVal === "string" && (rawVal.includes("/") || rawVal.includes(","))) {
                const parts = rawVal.split(/[\/,]/).map(s => s.trim()).filter(Boolean);
                const picked = parts[tierIndex] !== undefined ? parts[tierIndex] : parts[0];
                return Number(picked);
            }
            return Number(rawVal);
        };

        const extractFeatureBonusesList = (feat) => {
            if (Array.isArray(feat.system?.bonuses) && feat.system.bonuses.length > 0) {
                return feat.system.bonuses;
            }
            const v3Entries = feat.flags?.["lancer-npc-creator"]?.v3?.entries ?? feat.flags?.["lancer-npc-import"]?.v3?.entries;
            if (Array.isArray(v3Entries)) {
                const collected = [];
                v3Entries.forEach(entry => {
                    if ( /^bonuses\.\d+$/.test(entry?.path || "") && Array.isArray(entry?.data?.bonuses)) {
                        collected.push(...entry.data.bonuses);
                    }
                });
                if (collected.length > 0) return collected;
            }
            return [];
        };

        // Aplicar bônus das características (como Esquiva Aprimorada, Reforçado, etc.)
        activeFeatures.forEach(feat => {
            const appliedBonusKeys = new Set();
            const featureBonuses = extractFeatureBonusesList(feat);

            // 1. Suporte ao formato oficial Lancer / Comp/Con v3 (feat.system.bonuses = [{ id, val, overwrite, replace }])
            if (featureBonuses.length > 0) {
                featureBonuses.forEach(b => {
                    if (!b || !b.id || b.condition) return;
                    if (b.val === undefined || b.val === null) return;
                    if ((b.accuracy || b.difficulty) && Number(b.val) === 0) return;

                    const rawId = String(b.id).trim().toLowerCase();
                    if (b.overwrite === true || b.replace === true || rawId === "sizes") return;

                    const normKey = normalizeStatKey(rawId);
                    const numVal = resolveTierStatValue(b.val);
                    if (stats[normKey] !== undefined && Number.isFinite(numVal)) {
                        stats[normKey] += numVal;
                        appliedBonusKeys.add(normKey);
                    }
                });
            }

            // 2. Suporte ao formato objeto v2 (feat.system.bonus) sem duplicar chaves já aplicadas via bonuses
            if (feat.system.bonus && typeof feat.system.bonus === "object" && !Array.isArray(feat.system.bonus)) {
                Object.entries(feat.system.bonus).forEach(([statName, val]) => {
                    const normKey = normalizeStatKey(statName);
                    if (appliedBonusKeys.has(normKey)) return;
                    const numVal = resolveTierStatValue(val);
                    if (stats[normKey] !== undefined && Number.isFinite(numVal)) {
                        stats[normKey] += numVal;
                    }
                });
            }
        });

        // Aplicar overrides das características (como Peão forçando HP=1, Estrutura=1, Estresse=1 ou Armadura Argus=6)
        activeFeatures.forEach(feat => {
            const featureBonuses = extractFeatureBonusesList(feat);
            if (featureBonuses.length > 0) {
                featureBonuses.forEach(b => {
                    if (!b || !b.id || b.condition) return;
                    const rawId = String(b.id).trim().toLowerCase();
                    if (b.overwrite !== true && b.replace !== true && rawId !== "sizes") return;

                    const normKey = normalizeStatKey(rawId);
                    const numVal = resolveTierStatValue(b.val);
                    if (stats[normKey] !== undefined && Number.isFinite(numVal)) {
                        stats[normKey] = numVal;
                    }
                });
            }

            if (feat.system.override && typeof feat.system.override === "object") {
                Object.entries(feat.system.override).forEach(([statName, val]) => {
                    const normKey = normalizeStatKey(statName);
                    const numVal = resolveTierStatValue(val);
                    if (stats[normKey] !== undefined && Number.isFinite(numVal)) {
                        stats[normKey] = numVal;
                    }
                });
            }
        });

        this._currentBaseStats = { ...baseStats };
        this._currentCalculatedStats = { ...stats };

        // 2. Montar interface HTML
        // Coluna Esquerda: Painel de Configurações
        const leftPanel = document.createElement("div");
        leftPanel.className = "creator-config-panel";

        // Barra Superior de Ações (Importar LCP)
        const topActions = document.createElement("div");
        topActions.className = "creator-actions-bar";
        topActions.innerHTML = `
            <button type="button" class="btn-open-lcp-import">
                <i class="fa-solid fa-file-import"></i> ${game.i18n.localize("LANCER_NPC_CREATOR.ImportLCP")}
            </button>
        `;
        topActions.querySelector(".btn-open-lcp-import").addEventListener("click", () => {
            new LcpImportDialog({ parentApp: this }).render({ force: true });
        });
        leftPanel.appendChild(topActions);

        // Seletor de Função (Filtro)
        const filterGroup = document.createElement("div");
        filterGroup.className = "form-group";
        filterGroup.innerHTML = `<label for="role-filter-select">${game.i18n.localize("LANCER_NPC_CREATOR.FilterByRole")}</label>`;
        const filterSelect = document.createElement("select");
        filterSelect.id = "role-filter-select";

        // Obter todas as funções únicas disponíveis
        const availableRoles = ["Todos", ...new Set(this.classes.map(c => c.system.role).filter(Boolean))].sort();
        availableRoles.forEach(r => {
            const selectedAttr = r === this.selectedRoleFilter ? "selected" : "";
            const displayLabel = r === "Todos" ? game.i18n.localize("LANCER_NPC_CREATOR.RoleAll") : r;
            filterSelect.innerHTML += `<option value="${r}" ${selectedAttr}>${displayLabel}</option>`;
        });

        filterSelect.addEventListener("change", (e) => {
            this.selectedRoleFilter = e.target.value;
            this.checkedOptionalLids = []; // Resetar opcionais ao trocar filtro
            this._renderAppContent(container);
        });
        filterGroup.appendChild(filterSelect);
        leftPanel.appendChild(filterGroup);

        // Seletor de Classe (Filtrado)
        const classGroup = document.createElement("div");
        classGroup.className = "form-group";
        classGroup.innerHTML = `<label for="class-select">${game.i18n.localize("LANCER_NPC_CREATOR.BaseClass")}</label>`;
        const classSelect = document.createElement("select");
        classSelect.id = "class-select";
        filteredClasses.forEach(c => {
            const selectedAttr = c.system.lid === this.selectedClassLid ? "selected" : "";
            classSelect.innerHTML += `<option value="${c.system.lid}" ${selectedAttr}>${c.name} (${c.system.role})</option>`;
        });
        classSelect.addEventListener("change", (e) => {
            this.selectedClassLid = e.target.value;
            this.checkedOptionalLids = []; // Resetar opcionais ao mudar de classe
            this._renderAppContent(container);
        });
        classGroup.appendChild(classSelect);
        leftPanel.appendChild(classGroup);

        // Seletor de Patamar (Tier)
        const tierGroup = document.createElement("div");
        tierGroup.className = "form-group";
        tierGroup.innerHTML = `
            <label>${game.i18n.localize("LANCER_NPC_CREATOR.CombatTier")}</label>
            <div class="tier-buttons">
                <div class="tier-btn ${this.selectedTier === 1 ? 'active' : ''}" data-tier="1">${game.i18n.localize("LANCER_NPC_CREATOR.Tier1")}</div>
                <div class="tier-btn ${this.selectedTier === 2 ? 'active' : ''}" data-tier="2">${game.i18n.localize("LANCER_NPC_CREATOR.Tier2")}</div>
                <div class="tier-btn ${this.selectedTier === 3 ? 'active' : ''}" data-tier="3">${game.i18n.localize("LANCER_NPC_CREATOR.Tier3")}</div>
            </div>
        `;
        tierGroup.querySelectorAll(".tier-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                this.selectedTier = Number(btn.dataset.tier);
                this._renderAppContent(container);
            });
        });
        leftPanel.appendChild(tierGroup);

        // Seletor de Modelos (Templates)
        const templatesGroup = document.createElement("div");
        templatesGroup.className = "form-group";
        templatesGroup.innerHTML = `<label>${game.i18n.localize("LANCER_NPC_CREATOR.ApplyTemplates")}</label>`;
        const templatesGrid = document.createElement("div");
        templatesGrid.className = "checkbox-grid";
        this.templates.forEach(t => {
            const checkedAttr = this.selectedTemplateLids.includes(t.system.lid) ? "checked" : "";
            templatesGrid.innerHTML += `
                <label class="checkbox-label">
                    <input type="checkbox" class="template-checkbox" value="${t.system.lid}" ${checkedAttr}>
                    ${t.name}
                </label>
            `;
        });
        templatesGrid.querySelectorAll(".template-checkbox").forEach(cb => {
            cb.addEventListener("change", () => {
                const lids = [];
                templatesGrid.querySelectorAll(".template-checkbox:checked").forEach(checkedCb => {
                    lids.push(checkedCb.value);
                });
                this.selectedTemplateLids = lids;

                // Limpar opcionais órfãos de modelos que foram desativados
                const activeOptionalLids = [...(selectedClass?.system?.optional_features || [])];
                lids.forEach(tLid => {
                    const template = this.templates.find(t => t.system.lid === tLid);
                    if (template) activeOptionalLids.push(...template.system.optional_features);
                });
                this.checkedOptionalLids = this.checkedOptionalLids.filter(lid => activeOptionalLids.includes(lid));

                this._renderAppContent(container);
            });
        });
        templatesGroup.appendChild(templatesGrid);
        leftPanel.appendChild(templatesGroup);

        // 1. Características Opcionais da Classe
        const classOptionalLids = [...(selectedClass?.system?.optional_features || [])];
        const classOptionalsGroup = document.createElement("div");
        classOptionalsGroup.className = "form-group";
        classOptionalsGroup.innerHTML = `<label>${game.i18n.localize("LANCER_NPC_CREATOR.ClassOptionalFeatures")}</label>`;
        const classOptionalsGrid = document.createElement("div");
        classOptionalsGrid.className = "checkbox-grid";

        if (classOptionalLids.length > 0) {
            classOptionalLids.forEach(lid => {
                const feat = this.features.find(f => f.system.lid === lid);
                if (feat) {
                    const checkedAttr = this.checkedOptionalLids.includes(lid) ? "checked" : "";
                    classOptionalsGrid.innerHTML += `
                        <label class="checkbox-label" title="${feat.system.effect ? feat.system.effect.replace(/"/g, '&quot;') : ''}">
                            <input type="checkbox" class="class-optional-checkbox" value="${lid}" ${checkedAttr}>
                            ${feat.name}
                        </label>
                    `;
                }
            });

            classOptionalsGrid.querySelectorAll(".class-optional-checkbox").forEach(cb => {
                cb.addEventListener("change", () => {
                    const checkedLids = Array.from(classOptionalsGrid.querySelectorAll(".class-optional-checkbox:checked")).map(c => c.value);
                    const templateLids = this.checkedOptionalLids.filter(lid => !classOptionalLids.includes(lid));
                    this.checkedOptionalLids = [...checkedLids, ...templateLids];
                    this._renderAppContent(container);
                });
            });
            classOptionalsGroup.appendChild(classOptionalsGrid);
        } else {
            classOptionalsGroup.innerHTML += `<div class="no-options" style="color: #a0aec0; font-size: 0.8rem; text-align: center;">${game.i18n.localize("LANCER_NPC_CREATOR.NoClassOptions")}</div>`;
        }
        leftPanel.appendChild(classOptionalsGroup);

        // 2. Características Opcionais dos Modelos (Templates)
        const templateOptionalLids = [];
        this.selectedTemplateLids.forEach(tLid => {
            const template = this.templates.find(t => t.system.lid === tLid);
            if (template) {
                templateOptionalLids.push(...template.system.optional_features);
            }
        });

        const templateOptionalsGroup = document.createElement("div");
        templateOptionalsGroup.className = "form-group";
        templateOptionalsGroup.innerHTML = `<label>${game.i18n.localize("LANCER_NPC_CREATOR.TemplateOptionalFeatures")}</label>`;
        const templateOptionalsGrid = document.createElement("div");
        templateOptionalsGrid.className = "checkbox-grid";

        if (templateOptionalLids.length > 0) {
            templateOptionalLids.forEach(lid => {
                const feat = this.features.find(f => f.system.lid === lid);
                if (feat) {
                    const checkedAttr = this.checkedOptionalLids.includes(lid) ? "checked" : "";
                    templateOptionalsGrid.innerHTML += `
                        <label class="checkbox-label" title="${feat.system.effect ? feat.system.effect.replace(/"/g, '&quot;') : ''}">
                            <input type="checkbox" class="template-optional-checkbox" value="${lid}" ${checkedAttr}>
                            ${feat.name}
                        </label>
                    `;
                }
            });

            templateOptionalsGrid.querySelectorAll(".template-optional-checkbox").forEach(cb => {
                cb.addEventListener("change", () => {
                    const checkedLids = Array.from(templateOptionalsGrid.querySelectorAll(".template-optional-checkbox:checked")).map(c => c.value);
                    const classLids = this.checkedOptionalLids.filter(lid => !templateOptionalLids.includes(lid));
                    this.checkedOptionalLids = [...classLids, ...checkedLids];
                    this._renderAppContent(container);
                });
            });
            templateOptionalsGroup.appendChild(templateOptionalsGrid);
        } else {
            templateOptionalsGroup.innerHTML += `<div class="no-options" style="color: #a0aec0; font-size: 0.8rem; text-align: center;">${game.i18n.localize("LANCER_NPC_CREATOR.NoTemplateOptions")}</div>`;
        }
        leftPanel.appendChild(templateOptionalsGroup);

        // Coluna Direita: Preview do PNJ (HUD)
        const rightPanel = document.createElement("div");
        rightPanel.className = "creator-preview-panel";

        // Cabeçalho HUD
        const modelsLabel = this.selectedTemplateLids.map(tLid => {
            const t = this.templates.find(temp => temp.system.lid === tLid);
            return t ? t.name : "";
        }).filter(x => x).join(" ") || game.i18n.localize("LANCER_NPC_CREATOR.CommonTemplate");

        rightPanel.innerHTML = `
            <div class="hud-header">
                <div class="hud-title">
                    <h2>${selectedClass ? selectedClass.name : ""}</h2>
                    <span>${game.i18n.localize("LANCER_NPC_CREATOR.RoleLabel")}: ${selectedClass?.system?.role || ""} | ${game.i18n.localize("LANCER_NPC_CREATOR.TemplatesLabel")}: ${modelsLabel}</span>
                </div>
                <div class="hud-badge">${game.i18n.localize("LANCER_NPC_CREATOR.TierLabel")} ${this.selectedTier}</div>
            </div>
        `;

        // Atributos Calculados (Grade HUD)
        // Atributos Calculados (Grade HUD) - Agora com Inputs
        const statsGrid = document.createElement("div");
        statsGrid.className = "stats-grid";

        // Estilo inline básico para fazer os inputs se mesclarem com a UI
        const inputStyle = "width: 100%; text-align: center; background: rgba(0,0,0,0.1); border: 1px dashed rgba(255,255,255,0.3); color: inherit; border-radius: 3px; font-family: inherit; font-size: inherit;";

        statsGrid.innerHTML = `
            <div class="stat-box highlight" title="${game.i18n.localize("LANCER_NPC_CREATOR.HPTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.HP")}</div>
                <input type="text" class="stat-value stat-input" data-stat="hp" value="${stats.hp ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box" title="${game.i18n.localize("LANCER_NPC_CREATOR.ArmorTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.Armor")}</div>
                <input type="text" class="stat-value stat-input" data-stat="armor" value="${stats.armor ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box" title="${game.i18n.localize("LANCER_NPC_CREATOR.EvasionTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.Evasion")}</div>
                <input type="text" class="stat-value stat-input" data-stat="evasion" value="${stats.evasion ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box" title="${game.i18n.localize("LANCER_NPC_CREATOR.EDefTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.EDef")}</div>
                <input type="text" class="stat-value stat-input" data-stat="edef" value="${stats.edef ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box highlight" title="${game.i18n.localize("LANCER_NPC_CREATOR.StructureTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.Structure")}</div>
                <input type="text" class="stat-value stat-input" data-stat="structure" value="${stats.structure ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box highlight" title="${game.i18n.localize("LANCER_NPC_CREATOR.StressTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.Stress")}</div>
                <input type="text" class="stat-value stat-input" data-stat="stress" value="${stats.stress ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box" title="${game.i18n.localize("LANCER_NPC_CREATOR.HeatCapTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.HeatCap")}</div>
                <input type="text" class="stat-value stat-input" data-stat="heatcap" value="${stats.heatcap ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box" title="${game.i18n.localize("LANCER_NPC_CREATOR.SpeedTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.Speed")}</div>
                <input type="text" class="stat-value stat-input" data-stat="speed" value="${stats.speed ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box" title="${game.i18n.localize("LANCER_NPC_CREATOR.SizeTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.Size")}</div>
                <input type="text" class="stat-value stat-input" data-stat="size" value="${stats.size ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box" title="${game.i18n.localize("LANCER_NPC_CREATOR.SensorRangeTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.SensorRange")}</div>
                <input type="text" class="stat-value stat-input" data-stat="sensor_range" value="${stats.sensor_range ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-box" title="${game.i18n.localize("LANCER_NPC_CREATOR.SaveTitle")}">
                <div class="stat-label">${game.i18n.localize("LANCER_NPC_CREATOR.Save")}</div>
                <input type="text" class="stat-value stat-input" data-stat="save" value="${stats.save ?? ""}" style="${inputStyle}">
            </div>
            <div class="stat-boxHighlight" style="background: rgba(226, 28, 52, 0.1); border: 1px solid #e21c34; border-radius: 4px; padding: 8px; text-align: center; display: flex; flex-direction: column; justify-content: center;" title="${game.i18n.localize("LANCER_NPC_CREATOR.ActivationsTitle")}">
                <div class="stat-label" style="color: #e21c34;">${game.i18n.localize("LANCER_NPC_CREATOR.Activations")}</div>
                <input type="text" class="stat-value stat-input" data-stat="activations" value="${stats.activations ?? ""}" style="${inputStyle} border-color: #e21c34;">
            </div>
        `;
        rightPanel.appendChild(statsGrid);

        // Lista de Características Ativas (Habilidades do PNJ)
        const featuresSec = document.createElement("div");
        featuresSec.className = "features-section";
        featuresSec.innerHTML = `<div class="features-title">${game.i18n.format("LANCER_NPC_CREATOR.EquippedFeaturesTitle", { count: activeFeatures.length })}</div>`;

        activeFeatures.forEach(feat => {
            // Limpar marcações markdown de efeito para exibição HTML simples
            const effectHtml = feat.system.effect
                ? feat.system.effect
                    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                    .replace(/\*(.*?)\*/g, '<em>$1</em>')
                    .replace(/\n/g, '<br>')
                : game.i18n.localize("LANCER_NPC_CREATOR.NoEffect");

            const originName = feat.system.origin ? feat.system.origin.name || feat.system.origin.type : game.i18n.localize("LANCER_NPC_CREATOR.OriginClass");

            featuresSec.innerHTML += `
                <div class="feature-card">
                    <div class="feature-header">
                        <span>${feat.name}</span>
                        <span class="feature-origin">${originName}</span>
                    </div>
                    <div class="feature-effect">${effectHtml}</div>
                </div>
            `;
        });
        rightPanel.appendChild(featuresSec);

        // Botão Gerar PNJ no Mundo
        const generateBtn = document.createElement("button");
        generateBtn.className = "generate-btn";
        generateBtn.disabled = !selectedClass;
        generateBtn.innerHTML = `<i class="fa-solid fa-folder-plus"></i> ${game.i18n.localize("LANCER_NPC_CREATOR.GenerateNPC")}`;
        generateBtn.addEventListener("click", async () => {
            if (!selectedClass) return;
            try {
                const templatesName = this.selectedTemplateLids.map(tLid => {
                    const t = this.templates.find(temp => temp.system.lid === tLid);
                    return t ? t.name : "";
                }).filter(x => x).join(" ");

                const actorName = `${selectedClass.name}${templatesName ? ' (' + templatesName + ')' : ''} - ${game.i18n.localize("LANCER_NPC_CREATOR.TierLabel")} ${this.selectedTier}`;

                // --- NOVO: Capturar os valores manuais dos inputs ---
                const customStats = {};
                let isModified = false; // Rastreador para saber se o usuário mudou algo
                rightPanel.querySelectorAll(".stat-input").forEach(input => {
                    const statName = input.dataset.stat;
                    const val = isNaN(input.value) || input.value.trim() === "" ? input.value : Number(input.value);
                    customStats[statName] = val;

                    // Verifica se o valor digitado é diferente do valor calculado automaticamente
                    if (val !== this._currentCalculatedStats[statName]) {
                        isModified = true;
                    }
                });

                // --- Estruturar o objeto do Ator corretamente ---
                const actorData = {
                    name: actorName,
                    type: "npc",
                    img: selectedClass.img || "systems/lancer/assets/icons/npc_class.svg",
                    system: {
                        tier: this.selectedTier,
                        hp: { value: customStats.hp },
                        structure: { value: customStats.structure },
                        stress: { value: customStats.stress },
                        heat: { value: 0 }
                    },
                    items: []
                };

                // --- CRIAR A CLASSE MODIFICADA ESPECIAL ---
                const modifiedClass = selectedClass.toObject();

                if (isModified) {
                    modifiedClass.name = `${modifiedClass.name} (${game.i18n.localize("LANCER_NPC_CREATOR.Custom")})`;
                    const tierIndex = this.selectedTier - 1;

                    Object.keys(customStats).forEach(statName => {
                        const inputVal = customStats[statName];

                        // Se for um número, precisamos subtrair os bônus de templates/features
                        // para que o Foundry não dobre esses bônus ao montar a ficha do NPC
                        if (typeof inputVal === "number" && typeof this._currentBaseStats[statName] === "number") {
                            const bonusFromTemplatesAndFeatures = this._currentCalculatedStats[statName] - this._currentBaseStats[statName];
                            modifiedClass.system.base_stats[tierIndex][statName] = inputVal - bonusFromTemplatesAndFeatures;
                        } else {
                            // Para valores em texto (como Size "1/2")
                            modifiedClass.system.base_stats[tierIndex][statName] = inputVal;
                        }
                    });
                }

                // Inserir a classe especial (ou a normal se nada foi alterado)
                actorData.items.push(modifiedClass);

                // Inserir os templates
                this.selectedTemplateLids.forEach(tLid => {
                    const t = this.templates.find(temp => temp.system.lid === tLid);
                    if (t) actorData.items.push(t.toObject());
                });

                // Inserir todas as características ativas
                activeFeatures.forEach(feat => {
                    const featObj = feat.toObject();
                    const featureBonuses = extractFeatureBonusesList(feat);
                    if (featureBonuses.length > 0) {
                        featObj.system.bonus = featObj.system.bonus && typeof featObj.system.bonus === "object" ? { ...featObj.system.bonus } : {};
                        featObj.system.override = featObj.system.override && typeof featObj.system.override === "object" ? { ...featObj.system.override } : {};
                        featureBonuses.forEach(b => {
                            if (!b || !b.id || b.condition) return;
                            if (b.val === undefined || b.val === null) return;
                            if ((b.accuracy || b.difficulty) && Number(b.val) === 0) return;
                            const rawId = String(b.id).trim().toLowerCase();
                            const normKey = normalizeStatKey(rawId);
                            const numVal = resolveTierStatValue(b.val);
                            if (!Number.isFinite(numVal)) return;
                            if (b.overwrite === true || b.replace === true || rawId === "sizes") {
                                featObj.system.override[normKey] = numVal;
                            } else if (featObj.system.bonus[normKey] === null || featObj.system.bonus[normKey] === undefined) {
                                featObj.system.bonus[normKey] = numVal;
                            }
                        });
                    }
                    actorData.items.push(featObj);
                });

                const actor = await Actor.create(actorData);
                if (actor.npcClassSwapPromises?.length > 0) {
                    await Promise.all(actor.npcClassSwapPromises);
                    actor.npcClassSwapPromises = [];
                }
                await actor.update({
                    "system.hp.value": customStats.hp,
                    "system.structure.value": customStats.structure,
                    "system.stress.value": customStats.stress
                });
                ui.notifications.info(game.i18n.format("LANCER_NPC_CREATOR.GenerateSuccess", { name: actor.name }));

                // Abrir a ficha do novo PNJ automaticamente
                actor.sheet.render(true);

                // Fechar a janela do criador
                this.close();
            } catch (err) {
                console.error("Lancer NPC Creator | Falha ao gerar o ator do PNJ:", err);
                ui.notifications.error(game.i18n.localize("LANCER_NPC_CREATOR.GenerateError"));
            }
        });
        rightPanel.appendChild(generateBtn);

        // Juntar colunas na janela
        container.appendChild(leftPanel);
        container.appendChild(rightPanel);

        // Restaurar posições de rolagem
        leftPanel.scrollTop = scrollPositions.config;
        rightPanel.scrollTop = scrollPositions.preview;
    }
}

// Inicializar shims de compatibilidade v3 LCP no arranque do Foundry
Hooks.once("init", () => {
    registerV3LcpShim();
});

// Inserir botões de acesso no diretório de atores na barra lateral do Foundry (compatível com V13 / ApplicationV2)
Hooks.on("renderActorDirectory", (app, html, data) => {
    if (!game.user.isGM) return;

    // Em Foundry V13, o elemento html é um HTMLElement puro.
    // Para manter retrocompatibilidade caso seja um objeto jQuery, resolvemos para HTMLElement:
    const element = html instanceof HTMLElement ? html : (html[0] || html);
    if (!element || !element.querySelector) return;

    // Encontrar a seção de botões de cabeçalho
    const headerActions = element.querySelector(".header-actions.action-buttons");
    if (headerActions) {
        // 1. Botão do Criador de PNJ
        if (!headerActions.querySelector(".npc-creator-btn")) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "npc-creator-btn";
            btn.innerHTML = `
                <span>${game.i18n.localize("LANCER_NPC_CREATOR.SidebarButton")}</span>
            `;
            btn.addEventListener("click", () => {
                new NpcCreatorApp().render({ force: true });
            });
            headerActions.appendChild(btn);
        }

        // 2. Botão de Atalho para Importação de LCP
        if (!headerActions.querySelector(".npc-creator-import-btn")) {
            const importBtn = document.createElement("button");
            importBtn.type = "button";
            importBtn.className = "npc-creator-import-btn";
            importBtn.title = game.i18n.localize("LANCER_NPC_CREATOR.ImportLCPTooltip");
            importBtn.innerHTML = `
                <i class="fa-solid fa-file-import"></i>
            `;
            importBtn.addEventListener("click", () => {
                new LcpImportDialog().render({ force: true });
            });
            headerActions.appendChild(importBtn);
        }
    }
});
