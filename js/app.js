const STORAGE_KEY = "cautelinha_apartamento_v1";
const DB_NAME = "cautelinha_fotos_db";
const DB_VERSION = 1;
const STORE_FOTOS = "fotos_itens";

const SECOES_PADRAO = [
  {
    id: "sala",
    titulo: "Sala de Estar / Jantar",
    itens: [
      "Pintura e paredes",
      "Piso e rodapés",
      "Tomadas e interruptores",
      "Janelas e fechaduras",
    ],
  },
  {
    id: "cozinha",
    titulo: "Cozinha",
    itens: [
      "Bancada e pia",
      "Torneira e sifão",
      "Revestimentos",
      "Armários e dobradiças",
    ],
  },
  {
    id: "quartos",
    titulo: "Quartos",
    itens: [
      "Portas e maçanetas",
      "Pintura e teto",
      "Persianas / esquadrias",
      "Instalação elétrica",
    ],
  },
  {
    id: "banheiros",
    titulo: "Banheiros",
    itens: [
      "Vaso sanitário e descarga",
      "Chuveiro e registros",
      "Box e rejuntes",
      "Ralos e escoamento",
      "Ventilação / exaustor",
    ],
  },
  {
    id: "area-servico",
    titulo: "Área de Serviço",
    itens: [
      "Tanque e torneira",
      "Ponto de máquina",
      "Ralos e escoamento",
      "Varal / cobertura",
    ],
  },
];

const STATUS_OPCOES = ["OK", "Atenção", "Avaria"];

let dbPromise = null;
const urlCache = new Map();

function obterDataHoje() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, "0");
  const dia = String(hoje.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

function abrirBancoFotos() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FOTOS)) {
        db.createObjectStore(STORE_FOTOS, { keyPath: "itemId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function salvarFotoItem(itemId, file) {
  const db = await abrirBancoFotos();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FOTOS, "readwrite");
    const store = tx.objectStore(STORE_FOTOS);
    store.put({
      itemId,
      blob: file,
      nomeArquivo: file.name || "foto.jpg",
      atualizadoEm: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function obterFotoItem(itemId) {
  const db = await abrirBancoFotos();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FOTOS, "readonly");
    const store = tx.objectStore(STORE_FOTOS);
    const req = store.get(itemId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function removerFotoItem(itemId) {
  const db = await abrirBancoFotos();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FOTOS, "readwrite");
    const store = tx.objectStore(STORE_FOTOS);
    store.delete(itemId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function limparTodasFotos() {
  const db = await abrirBancoFotos();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FOTOS, "readwrite");
    const store = tx.objectStore(STORE_FOTOS);
    store.clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function criarEstadoInicial() {
  return {
    dados: {
      tipo: "Entrada",
      data: obterDataHoje(),
      endereco: "",
      unidade: "",
      responsavel: "",
      proprietario: "",
      inquilino: "",
      hidrometro: "",
      medidorLuz: "",
      medidorGas: "",
      qtdChaves: "",
      tagsGaragem: "",
      observacoesGerais: "",
      condicaoEntrega: "Aprovada sem ressalvas",
    },
    secoes: SECOES_PADRAO.map((sec, sIdx) => ({
      id: sec.id,
      titulo: sec.titulo,
      itens: sec.itens.map((nome, iIdx) => ({
        id: `${sec.id}-${sIdx}-${iIdx}`,
        nome,
        status: "OK",
        observacao: "",
        temFoto: false,
      })),
    })),
  };
}

function normalizarEstado(raw) {
  const base = criarEstadoInicial();
  if (!raw || typeof raw !== "object") return base;

  const estado = {
    dados: { ...base.dados, ...(raw.dados || {}) },
    secoes:
      Array.isArray(raw.secoes) && raw.secoes.length ? raw.secoes : base.secoes,
  };

  estado.secoes = estado.secoes.map((sec) => ({
    ...sec,
    itens: (sec.itens || []).map((item) => ({
      ...item,
      status:
        item.status === "Avária"
          ? "Avaria"
          : item.status === "N/A" || item.status === ""
            ? ""
            : STATUS_OPCOES.includes(item.status)
              ? item.status
              : "OK",
      observacao: item.observacao || "",
      temFoto: Boolean(item.temFoto),
    })),
  }));

  return estado;
}

function carregarEstado() {
  try {
    const salvo = localStorage.getItem(STORAGE_KEY);
    if (!salvo) return criarEstadoInicial();
    return normalizarEstado(JSON.parse(salvo));
  } catch {
    return criarEstadoInicial();
  }
}

let estado = carregarEstado();

function salvarEstado() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(estado));
  atualizarResumo();
}

function atualizarResumo() {
  let total = 0;
  const contadores = { OK: 0, Atenção: 0, Avaria: 0 };

  estado.secoes.forEach((sec) => {
    sec.itens.forEach((item) => {
      total += 1;
      if (contadores[item.status] !== undefined) {
        contadores[item.status] += 1;
      }
    });
  });

  document.getElementById("count-total").textContent = total;
  document.getElementById("count-ok").textContent = contadores.OK;
  document.getElementById("count-atencao").textContent = contadores["Atenção"];
  document.getElementById("count-avaria").textContent = contadores.Avaria;
}

function sincronizarCondicaoEntrega() {
  const select = document.getElementById("condicao-entrega");
  const semRessalvas = select.querySelector(
    'option[value="Aprovada sem ressalvas"]',
  );
  const temPendencias = estado.secoes.some((secao) =>
    secao.itens.some(
      (item) => item.status === "Atenção" || item.status === "Avaria",
    ),
  );

  semRessalvas.disabled = temPendencias;

  if (temPendencias && select.value === "Aprovada sem ressalvas") {
    select.value = "Aprovada com ressalvas";
    estado.dados.condicaoEntrega = select.value;
    return true;
  }

  return false;
}

function prepararConteudoImpressao() {
  document.getElementById("condicao-entrega-impressao").textContent =
    estado.dados.condicaoEntrega;

  const lista = document.getElementById("resumo-avarias-lista");
  lista.textContent = "";

  const avarias = estado.secoes.flatMap((secao) =>
    secao.itens
      .filter((item) => item.status === "Avaria")
      .map((item) => ({ secao: secao.titulo, item })),
  );

  if (avarias.length === 0) {
    const itemVazio = document.createElement("li");
    itemVazio.textContent = "Nenhuma avaria registrada.";
    lista.appendChild(itemVazio);
    return;
  }

  avarias.forEach(({ secao, item }) => {
    const linha = document.createElement("li");
    linha.textContent = `${secao} — ${item.nome}${
      item.observacao ? `: ${item.observacao}` : ""
    }`;
    lista.appendChild(linha);
  });
}

function preencherCamposGerais() {
  document.getElementById("tipo-vistoria").value = estado.dados.tipo;
  const campoData = document.getElementById("data-vistoria");
  const hoje = obterDataHoje();
  campoData.min = hoje;
  campoData.value =
    !estado.dados.data || estado.dados.data < hoje ? hoje : estado.dados.data;
  estado.dados.data = campoData.value;
  document.getElementById("endereco").value = estado.dados.endereco;
  document.getElementById("unidade").value = estado.dados.unidade;
  document.getElementById("responsavel").value = estado.dados.responsavel;
  document.getElementById("proprietario").value = estado.dados.proprietario;
  document.getElementById("inquilino").value = estado.dados.inquilino;
  document.getElementById("hidrometro").value = estado.dados.hidrometro;
  document.getElementById("medidor-luz").value = estado.dados.medidorLuz;
  document.getElementById("medidor-gas").value = estado.dados.medidorGas;
  document.getElementById("qtd-chaves").value = estado.dados.qtdChaves;
  document.getElementById("tags-garagem").value = estado.dados.tagsGaragem;
  document.getElementById("observacoes-gerais").value =
    estado.dados.observacoesGerais;
  document.getElementById("condicao-entrega").value =
    estado.dados.condicaoEntrega;
}

async function renderizarFotoNoBloco(item, fotoBox) {
  fotoBox.innerHTML = "";
  const registro = await obterFotoItem(item.id);
  if (!registro || !registro.blob) {
    item.temFoto = false;
    return;
  }

  const anterior = urlCache.get(item.id);
  if (anterior) URL.revokeObjectURL(anterior);

  const url = URL.createObjectURL(registro.blob);
  urlCache.set(item.id, url);

  const img = document.createElement("img");
  img.src = url;
  img.alt = `Foto da avaria: ${item.nome}`;
  img.className = "foto-preview";

  const legenda = document.createElement("span");
  legenda.className = "foto-legenda";
  legenda.textContent = `Foto anexada: ${registro.nomeArquivo}`;

  const btnRemoverFoto = document.createElement("button");
  btnRemoverFoto.type = "button";
  btnRemoverFoto.className = "btn btn-secundario btn-sm btn-remover-foto";
  btnRemoverFoto.textContent = "Remover foto";
  btnRemoverFoto.addEventListener("click", async () => {
    await removerFotoItem(item.id);
    if (urlCache.has(item.id)) {
      URL.revokeObjectURL(urlCache.get(item.id));
      urlCache.delete(item.id);
    }
    item.temFoto = false;
    salvarEstado();
    await renderizarFotoNoBloco(item, fotoBox);
  });

  fotoBox.append(img, legenda, btnRemoverFoto);
}

function renderizarSecoes() {
  const container = document.getElementById("secoes-container");
  container.innerHTML = "";

  estado.secoes.forEach((secao) => {
    const painel = document.createElement("section");
    painel.className = "painel";

    const topo = document.createElement("div");
    topo.className = "secao-topo";
    topo.innerHTML = `<h2 style="margin:0;border:none;padding:0;">${secao.titulo}</h2>`;
    painel.appendChild(topo);

    secao.itens.forEach((item) => {
      const bloco = document.createElement("div");
      bloco.className = "item-bloco";

      const linha = document.createElement("div");
      linha.className = "item-linha";

      const nomeEl = document.createElement("span");
      nomeEl.className = "item-nome";
      nomeEl.textContent = item.nome;

      const select = document.createElement("select");
      select.className = "select-status";
      select.dataset.status = item.status;
      STATUS_OPCOES.forEach((op) => {
        const opt = document.createElement("option");
        opt.value = op;
        opt.textContent = op;
        opt.selected = item.status === op;
        select.appendChild(opt);
      });
      if (!STATUS_OPCOES.includes(item.status)) {
        select.selectedIndex = -1;
      }

      const obsInput = document.createElement("input");
      obsInput.type = "text";
      obsInput.placeholder = "Observação do item...";
      obsInput.value = item.observacao;
      obsInput.addEventListener("input", () => {
        item.observacao = obsInput.value;
        salvarEstado();
      });

      const fotoBox = document.createElement("div");
      fotoBox.className = "foto-anexo";

      const inputFoto = document.createElement("input");
      inputFoto.type = "file";
      inputFoto.accept = "image/*";
      inputFoto.className = "no-print";
      inputFoto.style.display = "none";

      const btnFoto = document.createElement("button");
      btnFoto.type = "button";
      btnFoto.className = "btn btn-secundario btn-sm btn-foto";
      btnFoto.textContent = "Selecionar foto";
      btnFoto.hidden = item.status !== "Avaria";
      btnFoto.addEventListener("click", () => inputFoto.click());

      const inputCamera = document.createElement("input");
      inputCamera.type = "file";
      inputCamera.accept = "image/*";
      inputCamera.setAttribute("capture", "environment");
      inputCamera.className = "no-print";
      inputCamera.style.display = "none";

      const btnCamera = document.createElement("button");
      btnCamera.type = "button";
      btnCamera.className = "btn btn-secundario btn-sm btn-foto";
      btnCamera.textContent = "Tirar foto";
      btnCamera.hidden = item.status !== "Avaria";
      btnCamera.addEventListener("click", () => inputCamera.click());

      const anexarFoto = async (input) => {
        const arquivo = input.files && input.files[0];
        if (!arquivo) return;
        await salvarFotoItem(item.id, arquivo);
        item.temFoto = true;
        salvarEstado();
        await renderizarFotoNoBloco(item, fotoBox);
        input.value = "";
      };

      inputFoto.addEventListener("change", () => anexarFoto(inputFoto));
      inputCamera.addEventListener("change", () => anexarFoto(inputCamera));

      select.addEventListener("change", () => {
        item.status = select.value;
        select.dataset.status = select.value;
        btnFoto.hidden = item.status !== "Avaria";
        btnCamera.hidden = item.status !== "Avaria";
        sincronizarCondicaoEntrega();
        salvarEstado();
      });

      const btnRemover = document.createElement("button");
      btnRemover.type = "button";
      btnRemover.className = "btn btn-secundario btn-sm btn-remover";
      btnRemover.textContent = "Remover";
      btnRemover.addEventListener("click", async () => {
        await removerFotoItem(item.id);
        if (urlCache.has(item.id)) {
          URL.revokeObjectURL(urlCache.get(item.id));
          urlCache.delete(item.id);
        }
        secao.itens = secao.itens.filter((i) => i.id !== item.id);
        salvarEstado();
        renderizarSecoes();
      });

      const acoes = document.createElement("div");
      acoes.className = "item-acoes";
      acoes.append(btnFoto, btnCamera, btnRemover, inputFoto, inputCamera);

      linha.append(nomeEl, select, obsInput, acoes);
      bloco.append(linha, fotoBox);
      painel.appendChild(bloco);

      renderizarFotoNoBloco(item, fotoBox);
    });

    const addBox = document.createElement("div");
    addBox.className = "adicionar-item";

    const novoInput = document.createElement("input");
    novoInput.type = "text";
    novoInput.placeholder = `Adicionar item em ${secao.titulo}...`;

    const btnAdd = document.createElement("button");
    btnAdd.type = "button";
    btnAdd.className = "btn btn-secundario btn-sm btn-add-secao";
    btnAdd.textContent = "+ Adicionar";
    btnAdd.addEventListener("click", () => {
      const nomeLimpo = novoInput.value.trim();
      if (!nomeLimpo) return;
      secao.itens.push({
        id: `${secao.id}-${Date.now()}`,
        nome: nomeLimpo,
        status: "OK",
        observacao: "",
        temFoto: false,
      });
      novoInput.value = "";
      salvarEstado();
      renderizarSecoes();
    });

    addBox.append(novoInput, btnAdd);
    painel.appendChild(addBox);
    container.appendChild(painel);
  });

  if (sincronizarCondicaoEntrega()) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(estado));
  }
  atualizarResumo();
}

function vincularEventos() {
  const mapaCampos = [
    ["tipo-vistoria", "tipo"],
    ["data-vistoria", "data"],
    ["endereco", "endereco"],
    ["unidade", "unidade"],
    ["responsavel", "responsavel"],
    ["proprietario", "proprietario"],
    ["inquilino", "inquilino"],
    ["hidrometro", "hidrometro"],
    ["medidor-luz", "medidorLuz"],
    ["medidor-gas", "medidorGas"],
    ["qtd-chaves", "qtdChaves"],
    ["tags-garagem", "tagsGaragem"],
    ["observacoes-gerais", "observacoesGerais"],
    ["condicao-entrega", "condicaoEntrega"],
  ];

  mapaCampos.forEach(([id, chave]) => {
    const el = document.getElementById(id);
    const evento =
      el.tagName === "SELECT" || el.type === "date" ? "change" : "input";
    el.addEventListener(evento, () => {
      if (el.type === "date") {
        const hoje = obterDataHoje();
        el.min = hoje;
        if (el.value && el.value < hoje) {
          el.value = hoje;
          el.reportValidity();
        }
      }
      estado.dados[chave] = el.value;
      salvarEstado();
    });
  });

  document.getElementById("btn-pdf").addEventListener("click", () => {
    const campoInvalido = document.querySelector("main [required]:invalid");
    if (campoInvalido) {
      campoInvalido.reportValidity();
      return;
    }
    window.print();
  });
  window.addEventListener("beforeprint", prepararConteudoImpressao);

  const modal = document.getElementById("modal-confirmar");
  document
    .getElementById("btn-reset")
    .addEventListener("click", () => modal.showModal());
  document
    .getElementById("btn-cancelar-reset")
    .addEventListener("click", () => modal.close());
  document
    .getElementById("btn-confirmar-reset")
    .addEventListener("click", async () => {
      await limparTodasFotos();
      urlCache.forEach((url) => URL.revokeObjectURL(url));
      urlCache.clear();
      estado = criarEstadoInicial();
      salvarEstado();
      preencherCamposGerais();
      renderizarSecoes();
      modal.close();
    });
}

preencherCamposGerais();
renderizarSecoes();
vincularEventos();
