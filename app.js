import { PGlite } from "https://cdn.jsdelivr.net/npm/@electric-sql/pglite/dist/index.js";

const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbztspXoujk0utTLYz2YZTWAXG3EyHwRbUG9fxEPYZLY7GYg3H7lWxVAZE5p7ctgSfq3/exec";
const STORAGE_KEY = "rascunho_prova_sql";

// Todos os tipos de log habilitados
const LOG_CONFIG = {
  pasteExterno: true,
  copy: false,
  cut: false,
  blur: true,
  visibilityChange: true,
  contextMenu: false,
  atalhosSuspeitos: true,
  resetBanco: false
};

let db = null;
let sqlScriptAtual = "";
let alunoNome = "";
let codigoProva = "";
let questoesAtuais = [];
let editores = {};
let logAntiCola = [];
let provaEnviada = false;
let autenticado = false;

// Guarda o último conteúdo copiado dentro da aplicação (Ctrl+C ou menu Copiar)
let ultimoCopiadoLocal = null;

function registrarLog(evento, detalhes = "") {
  if (provaEnviada || !autenticado) return;

  const registro = {
    timestamp: new Date().toISOString(),
    evento,
    detalhes: String(detalhes)
  };
  logAntiCola.push(registro);

  // Envio em tempo real para o Apps Script
  //if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.startsWith("COLE_AQUI")) return;
  if (!APPS_SCRIPT_URL) return;

  fetch(APPS_SCRIPT_URL, {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      acao: "log_evento",
      codigo: codigoProva,
      aluno: alunoNome,
      evento: registro.evento,
      detalhes: registro.detalhes
    })
  }).catch(() => {
    // Falha de rede momentânea no log em tempo real não bloqueia o aluno
  });
}

function obterTextoSelecionadoAtual() {
  const sel = window.getSelection ? window.getSelection().toString() : "";
  if (sel) return sel;

  const active = document.activeElement;
  if (active && typeof active.selectionStart === "number" && typeof active.value === "string") {
    return active.value.slice(active.selectionStart, active.selectionEnd);
  }
  return "";
}

function capturarCopiaLocal(e) {
  let textoCopiado = "";

  if (e && e.clipboardData && typeof e.clipboardData.getData === "function") {
    textoCopiado = e.clipboardData.getData("text/plain") || "";
  }

  if (!textoCopiado) {
    const cmAtivo = Object.values(editores).find((cm) => cm.hasFocus());
    if (cmAtivo) {
      textoCopiado = cmAtivo.getSelection() || "";
    }
  }

  if (!textoCopiado) {
    textoCopiado = obterTextoSelecionadoAtual();
  }

  ultimoCopiadoLocal = textoCopiado;

  if (LOG_CONFIG.copy) {
    registrarLog("COPY", `Tamanho: ${textoCopiado.length} | Conteúdo: ${textoCopiado.slice(0, 500)}`);
  }
}

function verificarETratarPaste(e) {
  if (!LOG_CONFIG.pasteExterno || provaEnviada) return;

  const textoColado = (e && e.clipboardData && typeof e.clipboardData.getData === "function")
    ? (e.clipboardData.getData("text/plain") || "")
    : "";

  const veioDeFora = (ultimoCopiadoLocal === null) || (textoColado !== ultimoCopiadoLocal);

  if (veioDeFora) {
    registrarLog(
      "PASTE_EXTERNO",
      `Tamanho: ${textoColado.length} | Conteúdo: ${textoColado}`
    );
  }
}

function configurarMonitoramento() {
  document.addEventListener("copy", (e) => {
    capturarCopiaLocal(e);
  });

  document.addEventListener("cut", (e) => {
    capturarCopiaLocal(e);
    if (LOG_CONFIG.cut) {
      registrarLog("CUT", "Operação de recortar executada.");
    }
  });

  document.addEventListener("paste", (e) => {
    verificarETratarPaste(e);
  }, true);

  window.addEventListener("blur", () => {
    if (LOG_CONFIG.blur) {
      registrarLog("WINDOW_BLUR", "Janela perdeu o foco.");
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (LOG_CONFIG.visibilityChange) {
      registrarLog("VISIBILITY_CHANGE", `Estado atual: ${document.visibilityState}`);
    }
  });

  document.addEventListener("contextmenu", (e) => {
    if (LOG_CONFIG.contextMenu) {
      const alvo = e.target && e.target.tagName ? e.target.tagName : "DESCONHECIDO";
      registrarLog("CONTEXT_MENU", `Menu de contexto aberto em: ${alvo}`);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!LOG_CONFIG.atalhosSuspeitos) return;

    const tecla = (e.key || "").toLowerCase();
    const ctrlOuCmd = e.ctrlKey || e.metaKey;

    if (tecla === "f12" || (ctrlOuCmd && e.shiftKey && ["i", "j", "c"].includes(tecla)) || (ctrlOuCmd && tecla === "u")) {
      registrarLog("ATALHO_DEVTOOLS_OU_FONTE", `Combinação: ctrl=${ctrlOuCmd}, shift=${e.shiftKey}, key=${tecla}`);
    }
  });
}

async function inicializarBancoComScript(sqlScript) {
  if (!sqlScript || !sqlScript.trim()) {
    throw new Error("Script SQL não retornado pela planilha (aba banco_script).");
  }
  //db = new PGlite();
  db = new PGlite({
    parsers: {
      1082: (val) => val
    }
  });
  
  await db.exec(sqlScript);
}

async function resetarBancoDados() {
  if (provaEnviada || !sqlScriptAtual) return;

  const confirmar = confirm("Deseja resetar o banco de dados para o estado inicial? As alterações feitas nas tabelas serão perdidas.");
  if (!confirmar) return;

  const btnReset = document.getElementById("btn-resetar-banco");
  btnReset.disabled = true;

  try {
    await inicializarBancoComScript(sqlScriptAtual);
    document.querySelectorAll(".resultado-sql").forEach((el) => {
      el.innerHTML = "<p><em>Banco resetado para o estado inicial.</em></p>";
    });
    if (LOG_CONFIG.resetBanco) {
      registrarLog("RESET_BANCO", "Banco de dados reinicializado pelo aluno.");
    }
  } catch (err) {
    alert(`Erro ao resetar o banco: ${err.message || err}`);
  } finally {
    btnReset.disabled = false;
  }
}

function salvarRascunhoLocal() {
  if (provaEnviada) return;
  const rascunho = {};
  for (const [num, cm] of Object.entries(editores)) {
    rascunho[num] = cm.getValue();
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    nome: alunoNome,
    codigo: codigoProva,
    respostas: rascunho
  }));
}

function renderizarQuestoes(questoes, rascunhoSalvo = {}) {
  questoesAtuais = questoes;
  const container = document.getElementById("lista-questoes");
  container.innerHTML = "";

  for (const chave of Object.keys(editores)) {
    delete editores[chave];
  }

  questoes.forEach((q) => {
    const num = String(q.numero);
    const card = document.createElement("article");
    card.className = "questao-card";
    card.innerHTML = `
      <h3>Questão ${num}</h3>
      <div class="enunciado">${q.enunciado}</div>
      <textarea id="editor-q-${num}"></textarea>
      <div class="acoes-questao">
        <button type="button" data-executar-q="${num}">Executar SQL</button>
      </div>
      <div id="resultado-q-${num}" class="resultado-sql"></div>
    `;
    container.appendChild(card);

    const textarea = document.getElementById(`editor-q-${num}`);
    const cm = CodeMirror.fromTextArea(textarea, {
      mode: "text/x-pgsql",
      lineNumbers: true,
      indentWithTabs: false,
      tabSize: 2
    });

    if (rascunhoSalvo[num]) {
      cm.setValue(rascunhoSalvo[num]);
    }

    cm.on("change", () => {
      salvarRascunhoLocal();
    });

    cm.on("paste", (_instance, event) => {
      verificarETratarPaste(event);
    });

    editores[num] = cm;
  });

  container.querySelectorAll("button[data-executar-q]").forEach((btn) => {
    btn.addEventListener("click", () => {
      executarSQL(btn.getAttribute("data-executar-q"));
    });
  });
}

function renderizarTabelaResultado(nomesColunas, linhas) {
  if (!Array.isArray(linhas) || linhas.length === 0) {
    return "<p><em>Consulta executada com sucesso (0 linhas retornadas).</em></p>";
  }

  const colunas = Array.isArray(nomesColunas) && nomesColunas.length > 0
    ? nomesColunas
    : (Array.isArray(linhas[0]) ? linhas[0].map((_, i) => `coluna_${i + 1}`) : Object.keys(linhas[0]));

  const cabecalho = colunas
    .map((c) => `<th>${escaparHTML(c)}</th>`)
    .join("");

  const linhasHTML = linhas
    .map((row) => {
      const celulas = colunas.map((c, idx) => {
        const valorBruto = Array.isArray(row) ? row[idx] : row[c];
        const valorFormatado = String(valorBruto ?? "");
        return `<td>${escaparHTML(valorFormatado)}</td>`;
      }).join("");

      return `<tr>${celulas}</tr>`;
    })
    .join("");

  return `
    <div class="tabela-scroll">
      <table class="tabela-resultado">
        <thead><tr>${cabecalho}</tr></thead>
        <tbody>${linhasHTML}</tbody>
      </table>
    </div>
  `;
}

function escaparHTML(texto) {
  return texto
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function executarSQL(numeroQuestao) {
  const cm = editores[numeroQuestao];
  const saida = document.getElementById(`resultado-q-${numeroQuestao}`);
  if (!cm || !saida) return;

  const selecao = cm.getSelection();
  const sql = (selecao && selecao.trim() ? selecao : cm.getValue()).trim();

  if (!sql) {
    saida.innerHTML = `<p class="erro-sql">Digite ou selecione um comando SQL antes de executar.</p>`;
    return;
  }


  try {
    const resultado = await db.exec(sql, undefined, { rowMode: "array" });
    const blocos = Array.isArray(resultado) ? resultado : [resultado];

    if (blocos.length === 0) {
      saida.innerHTML = "<p><em>Comando executado com sucesso.</em></p>";
      return;
    }

    saida.innerHTML = blocos
      .map((bloco, idx) => {
        const linhas = bloco && Array.isArray(bloco.rows) ? bloco.rows : [];
        const nomesColunas =
          bloco && Array.isArray(bloco.fields) && bloco.fields.length > 0
            ? bloco.fields.map((campo, colIdx) =>
                campo && campo.name ? campo.name : `coluna_${colIdx + 1}`
              )
            : linhas[0]
              ? linhas[0].map((_, colIdx) => `coluna_${colIdx + 1}`)
              : [];

        const titulo = blocos.length > 1 ? `<p>Resultado ${idx + 1}:</p>` : "";
        return `${titulo}${renderizarTabelaResultado(nomesColunas, linhas)}`;
      })
      .join("");
  } catch (err) {
    saida.innerHTML = `<p class="erro-sql">Erro SQL: ${escaparHTML(err.message || String(err))}</p>`;
  }
}

async function validarEIniciarProva() {
  const inputNome = document.getElementById("input-nome");
  const inputCodigo = document.getElementById("input-codigo");
  const msgErro = document.getElementById("mensagem-validacao");
  const btnIniciar = document.getElementById("btn-iniciar");

  const nome = inputNome.value.trim();
  const codigo = inputCodigo.value.trim().toUpperCase();
  const partesNome = nome.split(/\s+/).filter(Boolean);

  msgErro.textContent = "";

  if (!nome || !codigo) {
    msgErro.textContent = "Preencha seu nome completo e o código da prova.";
    return;
  }

  if (nome.length < 5 || partesNome.length < 2) {
    msgErro.textContent = "Informe seu nome completo (nome e sobrenome).";
    return;
  }

  btnIniciar.disabled = true;
  btnIniciar.textContent = "Validando...";

  try {
    const url = `${APPS_SCRIPT_URL}?acao=validar_codigo&codigo=${encodeURIComponent(codigo)}`;
    const resp = await fetch(url);
    const dados = await resp.json();

    if (!dados.valido) {
      msgErro.textContent = dados.erro || "Código inválido ou já utilizado.";
      btnIniciar.disabled = false;
      btnIniciar.textContent = "Validar Código e Iniciar Prova";
      return;
    }

    alunoNome = nome;
    codigoProva = codigo;
    sqlScriptAtual = dados.sqlScript || "";
    logAntiCola = [];
    provaEnviada = false;
    ultimoCopiadoLocal = null;

    await inicializarBancoComScript(sqlScriptAtual);
	autenticado = true;
	
    const rascunhoParse = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    const rascunhoDoCodigo = (rascunhoParse && rascunhoParse.codigo === codigoProva)
      ? (rascunhoParse.respostas || {})
      : {};

    renderizarQuestoes(dados.questoes || [], rascunhoDoCodigo);

    document.getElementById("exibir-nome").textContent = alunoNome;
    document.getElementById("exibir-codigo").textContent = codigoProva;
    document.getElementById("tela-identificacao").style.display = "none";
    document.getElementById("area-prova").style.display = "block";
    document.getElementById("status-sistema").textContent = "Ambiente PostgreSQL pronto. Responda às questões abaixo.";

    Object.values(editores).forEach((cm) => cm.refresh());
    registrarLog("INICIO_PROVA", `Código validado para ${alunoNome}.`);
  } catch (err) {
    msgErro.textContent = `Falha ao iniciar prova: ${err.message || err}`;
    btnIniciar.disabled = false;
    btnIniciar.textContent = "Validar Código e Iniciar Prova";
  }
}

async function enviarProva() {
  if (provaEnviada) return;

  const confirmar = confirm(
    "Atenção: após confirmar o envio, você NÃO poderá alterar suas respostas nem reenviar a prova, e este código de uso único será encerrado.\n\nDeseja enviar definitivamente agora?"
  );
  if (!confirmar) return;

  const btnEnviar = document.getElementById("btn-enviar-prova");
  btnEnviar.disabled = true;
  btnEnviar.textContent = "Enviando...";

  const respostasFinais = {};
  for (const [num, cm] of Object.entries(editores)) {
    respostasFinais[num] = cm.getValue();
  }

  try {
    const resp = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        acao: "enviar_prova",
        codigo: codigoProva,
        aluno: alunoNome,
        respostas: respostasFinais
      })
    });

    const resultado = await resp.json();

    if (!resultado.ok) {
      alert(resultado.erro || "Não foi possível registrar o envio.");
      btnEnviar.disabled = false;
      btnEnviar.textContent = "Finalizar e Enviar Respostas";
      return;
    }
	registrarLog("FIM_PROVA", "Prova Enviada");
    provaEnviada = true;
    localStorage.removeItem(STORAGE_KEY);
    btnEnviar.style.display = "none";
    document.getElementById("status-sistema").textContent = "Prova enviada com sucesso.";
    alert("Respostas enviadas com sucesso!");
	window.location.reload();
  } catch (err) {
    alert(`Erro de comunicação ao enviar: ${err.message || err}`);
    btnEnviar.disabled = false;
    btnEnviar.textContent = "Finalizar e Enviar Respostas";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  configurarMonitoramento();

  document.getElementById("btn-iniciar").addEventListener("click", validarEIniciarProva);
  document.getElementById("btn-resetar-banco").addEventListener("click", resetarBancoDados);
  document.getElementById("btn-enviar-prova").addEventListener("click", enviarProva);
});
