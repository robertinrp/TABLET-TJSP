import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const config = window.SUPABASE_CONFIG || {};
const collections = {
  processos: "processos",
  alvaras: "alvaras",
  portes: "portes",
  cartorio: "cartorio",
  diario: "diario",
  fases: "phase_tasks"
};

const state = {
  processos: [],
  alvaras: [],
  portes: [],
  cartorio: [],
  diario: [],
  fases: {},
  users: []
};

const titles = {
  dashboard: "Painel institucional",
  processos: "Processos judiciais",
  alvaras: "Sistema de alvarás",
  porte: "Autorização para porte",
  cartorio: "Cartório Judicial",
  diario: "Diário Oficial",
  estrutura: "Estrutura organizacional",
  implantacao: "Fases de implantação",
  admin: "Administração"
};

let supabase = null;
let currentUser = null;
let currentProfile = null;
let realtimeChannels = [];
let appReady = false;

document.addEventListener("DOMContentLoaded", () => {
  bindNavigation();
  bindForms();
  bindUtilities();
  bindAuth();
  initializeSupabase();
});

function bindAuth() {
  document.getElementById("loginGoogle").addEventListener("click", signInWithGoogle);
  document.getElementById("logoutButton").addEventListener("click", signOut);
}

async function initializeSupabase() {
  if (!isConfigValid()) {
    showAuth("Configure o Supabase em supabase-config.js antes de publicar o site.");
    document.getElementById("loginGoogle").disabled = true;
    return;
  }

  supabase = createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    handleSession(session);
  });

  const { data } = await supabase.auth.getSession();
  await handleSession(data.session);
}

function isConfigValid() {
  return Boolean(
    config.url &&
    config.anonKey &&
    !config.url.includes("COLE_AQUI") &&
    !config.anonKey.includes("COLE_AQUI")
  );
}

async function signInWithGoogle() {
  await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: window.location.origin + window.location.pathname
    }
  });
}

async function signOut() {
  await removeRealtimeSubscriptions();
  await supabase.auth.signOut();
  currentUser = null;
  currentProfile = null;
  lockApp();
}

async function handleSession(session) {
  if (!supabase) return;

  if (!session?.user) {
    lockApp();
    return;
  }

  currentUser = session.user;
  await syncProfile(session.user);
  const profile = await loadCurrentProfile(session.user.id);

  if (!profile || profile.status === "blocked") {
    await supabase.auth.signOut();
    showAuth("Seu usuário está bloqueado ou sem perfil ativo.");
    return;
  }

  currentProfile = profile;
  unlockApp();
  await loadAllData();
  await subscribeRealtime();
}

async function syncProfile(user) {
  const metadata = user.user_metadata || {};
  const { error } = await supabase.rpc("sync_user_profile", {
    p_nome: metadata.full_name || metadata.name || user.email,
    p_email: user.email,
    p_avatar: metadata.avatar_url || metadata.picture || ""
  });

  if (error) {
    console.error(error);
    showAuth("Não foi possível sincronizar seu usuário no Supabase.");
  }
}

async function loadCurrentProfile(id) {
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("id", id)
    .single();

  if (error) {
    console.error(error);
    return null;
  }

  return data;
}

function unlockApp() {
  document.getElementById("authGate").classList.add("hidden");
  document.querySelector(".tablet-shell").classList.remove("locked");
  document.getElementById("userStatus").textContent = `${currentProfile.nome} - ${currentProfile.role}`;
  document.querySelectorAll(".admin-only").forEach((item) => {
    item.hidden = !isAdmin();
  });
}

function lockApp() {
  showAuth("Entre com sua conta Google para acessar o painel colaborativo.");
  document.querySelector(".tablet-shell").classList.add("locked");
  document.querySelectorAll(".admin-only").forEach((item) => {
    item.hidden = true;
  });
}

function showAuth(message) {
  document.getElementById("authGate").classList.remove("hidden");
  document.getElementById("authMessage").textContent = message;
}

function isAdmin() {
  return currentProfile?.role === "Administrador";
}

function bindNavigation() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.view));
  });

  document.querySelectorAll("[data-jump]").forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.jump));
  });
}

function setView(view) {
  if (view === "admin" && !isAdmin()) {
    view = "dashboard";
  }

  document.querySelectorAll(".view").forEach((section) => {
    section.classList.toggle("active", section.id === view);
  });
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === view);
  });
  document.getElementById("viewTitle").textContent = titles[view] || titles.dashboard;

  if (view === "admin" && isAdmin()) {
    loadUsers();
  }
}

function bindForms() {
  bindForm("processForm", "processos");
  bindForm("permitForm", "alvaras");
  bindForm("weaponForm", "portes");
  bindForm("registryForm", "cartorio");
  bindForm("journalForm", "diario", (record) => ({ ...record, data: new Date().toISOString() }));

  document.getElementById("processSearch").addEventListener("input", renderProcesses);
  document.getElementById("adminSearch").addEventListener("input", renderAdminUsers);
}

function bindForm(formId, collection, mapRecord = (record) => record) {
  const form = document.getElementById(formId);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!appReady) return;

    const formData = new FormData(form);
    const record = normalizePayload(collection, mapRecord(Object.fromEntries(formData.entries())));
    const { error } = await supabase.from(collections[collection]).insert(record);

    if (error) {
      alert("Não foi possível salvar. Verifique as permissões no Supabase.");
      console.error(error);
      return;
    }

    form.reset();
    await loadCollection(collection);
  });
}

function normalizePayload(collection, record) {
  if (collection === "processos") {
    return { ...record, audiencia: record.audiencia || null };
  }
  if (collection === "alvaras") {
    return { ...record, validade: record.validade || null };
  }
  return record;
}

function bindUtilities() {
  document.getElementById("exportData").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "dados-tjsp-pirituba-rp.json";
    link.click();
    URL.revokeObjectURL(link.href);
  });

  document.getElementById("resetDemo").addEventListener("click", loadAllData);

  document.querySelectorAll("[data-print]").forEach((button) => {
    button.addEventListener("click", () => window.print());
  });
}

async function loadAllData() {
  if (!supabase || !currentUser) return;

  await Promise.all([
    loadCollection("processos"),
    loadCollection("alvaras"),
    loadCollection("portes"),
    loadCollection("cartorio"),
    loadCollection("diario"),
    loadPhases()
  ]);

  if (isAdmin()) {
    await loadUsers();
  }

  appReady = true;
  renderAll();
}

async function loadCollection(collection) {
  const orderColumn = collection === "diario" ? "data" : "created_at";
  const { data, error } = await supabase
    .from(collections[collection])
    .select("*")
    .order(orderColumn, { ascending: false });

  if (error) {
    console.error(error);
    return;
  }

  state[collection] = data || [];
  renderAll();
}

async function loadPhases() {
  const { data, error } = await supabase
    .from(collections.fases)
    .select("*")
    .order("sort_order", { ascending: true });

  if (error) {
    console.error(error);
    return;
  }

  state.fases = {};
  (data || []).forEach((item) => {
    state.fases[item.phase] ||= [];
    state.fases[item.phase].push([item.label, item.checked, item.id]);
  });
  renderAll();
}

async function loadUsers() {
  if (!isAdmin()) return;

  const { data, error } = await supabase
    .from("users")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    return;
  }

  state.users = data || [];
  renderAdminUsers();
}

async function subscribeRealtime() {
  await removeRealtimeSubscriptions();

  Object.entries(collections).forEach(([collection, table]) => {
    const channel = supabase
      .channel(`realtime-${table}`)
      .on("postgres_changes", { event: "*", schema: "public", table }, () => {
        if (collection === "fases") {
          loadPhases();
        } else {
          loadCollection(collection);
        }
      })
      .subscribe();

    realtimeChannels.push(channel);
  });

  if (isAdmin()) {
    const usersChannel = supabase
      .channel("realtime-users")
      .on("postgres_changes", { event: "*", schema: "public", table: "users" }, () => {
        loadCurrentProfile(currentUser.id).then((profile) => {
          currentProfile = profile;
          unlockApp();
          loadUsers();
        });
      })
      .subscribe();

    realtimeChannels.push(usersChannel);
  }
}

async function removeRealtimeSubscriptions() {
  await Promise.all(realtimeChannels.map((channel) => supabase?.removeChannel(channel)));
  realtimeChannels = [];
}

function renderAll() {
  renderMetrics();
  renderHearings();
  renderProcesses();
  renderPermits();
  renderWeapons();
  renderRegistry();
  renderJournal();
  renderPhases();
}

function renderMetrics() {
  const metrics = [
    ["Processos", state.processos.length],
    ["Alvarás", state.alvaras.length],
    ["Portes", state.portes.length],
    ["Publicações", state.diario.length]
  ];

  document.getElementById("metricGrid").innerHTML = metrics.map(([label, value]) => `
    <article class="metric">
      <span>${label}</span>
      <strong>${value}</strong>
    </article>
  `).join("");
}

function renderHearings() {
  const hearings = state.processos
    .filter((item) => item.audiencia)
    .sort((a, b) => new Date(a.audiencia) - new Date(b.audiencia))
    .slice(0, 4);

  const html = hearings.length ? hearings.map((item) => `
    <article>
      <strong>${escapeHtml(item.tipo)} - ${escapeHtml(item.autor)}</strong>
      <span>${formatDateTime(item.audiencia)} com ${escapeHtml(item.responsavel)}</span>
    </article>
  `).join("") : emptyMessage("Nenhuma audiência marcada.");

  document.getElementById("hearingList").innerHTML = html;
}

function renderProcesses() {
  const query = document.getElementById("processSearch")?.value?.toLowerCase() || "";
  const items = state.processos.filter((item) => JSON.stringify(item).toLowerCase().includes(query));

  document.getElementById("processList").innerHTML = items.length ? items.map((item) => recordHtml({
    title: `${item.tipo} - ${item.autor} x ${item.reu}`,
    lines: [
      `Responsável: ${item.responsavel}`,
      item.audiencia ? `Audiência: ${formatDateTime(item.audiencia)}` : "Audiência: não marcada",
      item.resumo || "Sem resumo."
    ],
    badges: [item.status, item.tipo],
    collection: "processos",
    id: item.id
  })).join("") : emptyMessage("Nenhum processo encontrado.");
}

function renderPermits() {
  document.getElementById("permitList").innerHTML = listOrEmpty(state.alvaras, (item) => recordHtml({
    title: `${item.empresa} - ${item.atividade}`,
    lines: [
      `Responsável: ${item.responsavel}`,
      item.validade ? `Validade: ${formatDate(item.validade)}` : "Validade: não informada",
      item.observacoes || "Sem observações."
    ],
    badges: [item.status],
    collection: "alvaras",
    id: item.id
  }), "Nenhum alvará registrado.");
}

function renderWeapons() {
  document.getElementById("weaponList").innerHTML = listOrEmpty(state.portes, (item) => recordHtml({
    title: item.solicitante,
    lines: [
      `Advogado: ${item.advogado}`,
      `Hospital: ${item.hospital}`,
      `Ministério Público: ${item.mp}`,
      item.justificativa || "Sem justificativa."
    ],
    badges: [item.status],
    collection: "portes",
    id: item.id
  }), "Nenhuma solicitação de porte registrada.");
}

function renderRegistry() {
  document.getElementById("registryList").innerHTML = listOrEmpty(state.cartorio, (item) => recordHtml({
    title: `${item.servico} - ${item.solicitante}`,
    lines: [
      `Servidor: ${item.servidor}`,
      item.detalhes || "Sem detalhes."
    ],
    badges: [item.status],
    collection: "cartorio",
    id: item.id
  }), "Nenhum atendimento aberto.");
}

function renderJournal() {
  document.getElementById("journalList").innerHTML = state.diario.length ? state.diario.map((item) => `
    <article class="journal">
      <strong>${escapeHtml(item.titulo)}</strong>
      <span>${escapeHtml(item.categoria)} - ${formatDateTime(item.data)} - ${escapeHtml(item.responsavel)}</span>
      <p>${escapeHtml(item.texto)}</p>
      <div class="record-actions">
        <button class="text-button" type="button" onclick="editRecord('diario', '${item.id}')">Editar</button>
        <button class="danger-button" type="button" onclick="removeRecord('diario', '${item.id}')">Excluir</button>
      </div>
    </article>
  `).join("") : emptyMessage("Nenhuma publicação no Diário Oficial.");
}

function renderPhases() {
  let total = 0;
  let done = 0;

  const html = Object.entries(state.fases).map(([phase, items]) => {
    const checks = items.map(([label, checked, id], index) => {
      total += 1;
      if (checked) done += 1;
      return `
        <label class="check-item">
          <input type="checkbox" ${checked ? "checked" : ""} onchange="togglePhase('${phase}', ${index})">
          <span>${escapeHtml(label)}</span>
        </label>
      `;
    }).join("");

    return `
      <article class="phase-group">
        <h3>${escapeHtml(phase)}</h3>
        <div class="check-list">${checks}</div>
      </article>
    `;
  }).join("");

  document.getElementById("phaseList").innerHTML = html || emptyMessage("Nenhuma fase cadastrada.");
  document.getElementById("phaseProgress").textContent = `${done} de ${total} itens concluídos`;
}

function renderAdminUsers() {
  const container = document.getElementById("adminUserList");
  if (!container) return;

  if (!isAdmin()) {
    container.innerHTML = emptyMessage("Acesso restrito a Administradores.");
    return;
  }

  const query = document.getElementById("adminSearch")?.value?.toLowerCase() || "";
  const users = state.users.filter((user) => JSON.stringify(user).toLowerCase().includes(query));

  container.innerHTML = users.length ? users.map((user) => `
    <article class="record">
      <div class="record-main">
        <strong>${escapeHtml(user.nome || user.email)}</strong>
        <span>${escapeHtml(user.email)}</span>
        <span>Cargo: ${escapeHtml(user.role)} - Status: ${escapeHtml(user.status)}</span>
        <span>Último login: ${formatDateTime(user.last_login)}</span>
        <div class="admin-controls">
          <select onchange="updateUserRole('${user.id}', this.value)">
            ${["Cidadão", "Servidor", "Magistrado", "Administrador"].map((role) => `
              <option value="${role}" ${user.role === role ? "selected" : ""}>${role}</option>
            `).join("")}
          </select>
          <button class="text-button" type="button" onclick="toggleUserStatus('${user.id}', '${user.status}')">${user.status === "blocked" ? "Desbloquear" : "Bloquear"}</button>
          <button class="danger-button" type="button" onclick="deleteUserProfile('${user.id}')">Excluir</button>
        </div>
      </div>
    </article>
  `).join("") : emptyMessage("Nenhum usuário encontrado.");
}

function recordHtml({ title, lines, badges, collection, id }) {
  return `
    <article class="record">
      <div class="record-main">
        <strong>${escapeHtml(title)}</strong>
        ${lines.map((line) => `<span>${escapeHtml(line)}</span>`).join("")}
        <div class="badge-row">
          ${badges.map((badge) => `<span class="badge ${badgeClass(badge)}">${escapeHtml(badge)}</span>`).join("")}
        </div>
      </div>
      <div class="record-actions">
        <button class="text-button" type="button" onclick="editRecord('${collection}', '${id}')">Editar</button>
        <button class="danger-button" type="button" onclick="removeRecord('${collection}', '${id}')">Excluir</button>
      </div>
    </article>
  `;
}

function listOrEmpty(items, mapItem, message) {
  return items.length ? items.map(mapItem).join("") : emptyMessage(message);
}

function emptyMessage(message) {
  return `<article class="record"><div class="record-main"><span>${message}</span></div></article>`;
}

async function removeRecord(collection, id) {
  const { error } = await supabase.from(collections[collection]).delete().eq("id", id);
  if (error) {
    alert("Não foi possível excluir. Verifique suas permissões.");
    console.error(error);
    return;
  }
  await loadCollection(collection);
}

async function editRecord(collection, id) {
  const current = state[collection]?.find((item) => item.id === id);
  if (!current) return;

  const fields = {
    processos: ["tipo", "autor", "reu", "responsavel", "audiencia", "status", "resumo"],
    alvaras: ["empresa", "atividade", "responsavel", "validade", "status", "observacoes"],
    portes: ["solicitante", "advogado", "hospital", "mp", "status", "justificativa"],
    cartorio: ["servico", "solicitante", "servidor", "status", "detalhes"],
    diario: ["categoria", "titulo", "responsavel", "texto"]
  }[collection];

  const updates = {};
  for (const field of fields) {
    const value = prompt(`Editar ${field}:`, current[field] || "");
    if (value === null) return;
    updates[field] = value;
  }

  const { error } = await supabase
    .from(collections[collection])
    .update(normalizePayload(collection, updates))
    .eq("id", id);

  if (error) {
    alert("Não foi possível editar. Verifique suas permissões.");
    console.error(error);
    return;
  }

  await loadCollection(collection);
}

async function togglePhase(phase, index) {
  const item = state.fases[phase]?.[index];
  if (!item) return;

  const [label, checked, id] = item;
  const { error } = await supabase.from(collections.fases).update({ checked: !checked }).eq("id", id);
  if (error) {
    alert("Não foi possível atualizar a fase.");
    console.error(error);
    return;
  }
  await loadPhases();
}

async function updateUserRole(id, role) {
  if (!isAdmin()) return;
  const { error } = await supabase.from("users").update({ role }).eq("id", id);
  if (error) {
    alert("Não foi possível alterar o cargo.");
    console.error(error);
    return;
  }
  await loadUsers();
}

async function toggleUserStatus(id, status) {
  if (!isAdmin()) return;
  const nextStatus = status === "blocked" ? "active" : "blocked";
  const { error } = await supabase.from("users").update({ status: nextStatus }).eq("id", id);
  if (error) {
    alert("Não foi possível alterar o status.");
    console.error(error);
    return;
  }
  await loadUsers();
}

async function deleteUserProfile(id) {
  if (!isAdmin()) return;
  if (!confirm("Excluir o perfil deste usuário?")) return;

  const { error } = await supabase.from("users").delete().eq("id", id);
  if (error) {
    alert("Não foi possível excluir o usuário.");
    console.error(error);
    return;
  }
  await loadUsers();
}

function badgeClass(value) {
  if (["Emitido", "Autorizado", "Concluído", "Sentenciado", "Apto"].includes(value)) return "ok";
  if (["Pendente", "Em análise", "Em tramitação", "Aguardando", "Renovação"].includes(value)) return "warn";
  return "info";
}

function formatDate(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(value));
}

function formatDateTime(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  }).format(new Date(value));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

window.removeRecord = removeRecord;
window.editRecord = editRecord;
window.togglePhase = togglePhase;
window.updateUserRole = updateUserRole;
window.toggleUserStatus = toggleUserStatus;
window.deleteUserProfile = deleteUserProfile;
