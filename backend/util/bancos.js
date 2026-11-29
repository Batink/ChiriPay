// Bancos e instituciones de Chile a los que se puede transferir el pago de un
// chofer, y tipos de cuenta. Se guarda la clave (ej: "bancoestado") y en la
// nómina se exporta el nombre. No se usan códigos de banco: la plantilla de
// pago es genérica y cada banco pide los suyos; si se arma la plantilla de un
// banco en particular, se agregan aquí.
const BANCOS = {
    "banco-de-chile": "Banco de Chile",
    "bancoestado": "BancoEstado",
    "santander": "Banco Santander",
    "bci": "Banco BCI",
    "itau": "Banco Itaú",
    "scotiabank": "Scotiabank",
    "bice": "Banco BICE",
    "security": "Banco Security",
    "falabella": "Banco Falabella",
    "ripley": "Banco Ripley",
    "consorcio": "Banco Consorcio",
    "internacional": "Banco Internacional",
    "hsbc": "HSBC Bank",
    "coopeuch": "Coopeuch",
    "mercado-pago": "Mercado Pago",
    "tenpo": "Tenpo",
    "los-heroes": "Prepago Los Héroes"
};

const TIPOS_CUENTA = {
    "corriente": "Cuenta corriente",
    "vista": "Cuenta vista / Cuenta RUT",
    "ahorro": "Cuenta de ahorro"
};

module.exports = { BANCOS, TIPOS_CUENTA };
