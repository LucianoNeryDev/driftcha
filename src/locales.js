import { DEFAULT_MESSAGES } from './messages.js';

/*
 * Translations of the UI strings, by language. Pass one as the `messages` option:
 *
 *   createDriftcha('#captcha', { lang: 'es', messages: LOCALES.es });
 *
 * They live in their own module so that a page which doesn't need them doesn't load them.
 * Each has every key of DEFAULT_MESSAGES with the same placeholders (test/locales.test.js).
 */

const de = {
  title: 'Bestätige, dass du ein Mensch bist',
  subtitle: 'Lies die Ziffern, die durch das Rauschen ziehen',
  progressLabel: 'Fortschritt der Prüfung',
  canvasLabel: 'Bewegtes Rauschen. Die Ziffern sind nur sichtbar, solange sie sich bewegen.',
  inputLabel: 'Die Ziffern, die du siehst',
  zoomIn: 'Vergrößern',
  zoomOut: 'Vergrößerte Ansicht schließen',
  pause: 'Pause',
  play: 'Abspielen',
  paused: 'Pausiert. Die Ziffern sind nur in Bewegung zu sehen: Drücke auf „Abspielen“.',

  verify: 'Prüfen',
  reload: 'Neuer Code',
  busy: 'Wird geprüft …',
  passed: '✓ OK',
  failed: 'Fehlgeschlagen',

  loading: 'Aufgabe wird geladen …',
  prompt: 'Gib die {length} Ziffern ein, die durch das Rauschen ziehen ({description}).',
  pressVerify: 'Drücke zum Absenden auf „Prüfen“ (oder noch einmal Enter).',
  needDigits: 'Gib alle {length} Ziffern ein, eine nach der anderen.',
  typingRejected: 'Das sah nicht getippt aus. Leere das Feld und tippe die Ziffern einzeln ein.',
  wrong: 'Leider falsch. Hier ist ein neuer Code.',
  stagePassed: 'Runde {done} geschafft. Jetzt die nächste: {description}.',
  clickRejected: 'Die Klickprüfung ist fehlgeschlagen. Bitte klicke noch einmal.',
  tooFast: 'Das ging sehr schnell. Sieh noch einmal hin und drücke dann wieder auf „Prüfen“.',
  success: 'Bestätigt. Du bist (wahrscheinlich) ein Mensch.',
  expired: 'Dieser Code ist abgelaufen. Hier ist ein neuer.',
  timedOut: 'Die Zeit für diesen Code ist um. Drücke auf „Neuer Code“.',
  networkError: 'Verbindungsproblem. Versuche es gleich noch einmal.',

  oneAtATime: 'Tippe immer nur eine Ziffer.',
  noPaste: 'Tippe die Ziffern einzeln ein. Einfügen und Ablegen sind deaktiviert.',
  noAutocorrect: 'Schalte die Autokorrektur aus und tippe die Ziffern einzeln ein.',
  plainDigits: 'Stelle die Tastatur auf normale Ziffern um und tippe sie einzeln ein.',

  doneTitle: 'Bestätigt',
  doneBody: 'Runden geschafft: {count}.',
  restart: 'Noch einmal',
  expiredTitle: 'Bestätigung abgelaufen',
  expiredBody: 'Sie gilt nur kurze Zeit. Bitte bestätige noch einmal.',
  required: 'Schließe zuerst diese Prüfung ab.',
  alternative: 'Nicht lesbar? Anders bestätigen',
  errorTitle: 'Server nicht erreichbar',
  errorBody: 'Der Prüfserver hat nicht geantwortet.',
  tooMany: 'Zu viele Versuche. Versuche es in {seconds} s noch einmal.',
  tryLater: 'Zu viele Versuche. Versuche es später noch einmal.',
  retry: 'Erneut versuchen',

  stages: {
    mono: { label: 'S/W', description: 'schwarz-weiß' },
    color: { label: 'Farbe', description: 'in Farbe' }
  }
};

const es = {
  title: 'Demuestra que eres una persona',
  subtitle: 'Lee los dígitos que se mueven entre el ruido',
  progressLabel: 'Progreso de la prueba',
  canvasLabel: 'Ruido animado. Los dígitos solo se ven mientras se mueven.',
  inputLabel: 'Los dígitos que ves',
  zoomIn: 'Ampliar',
  zoomOut: 'Salir de la vista ampliada',
  pause: 'Pausar',
  play: 'Reproducir',
  paused: 'En pausa. Los dígitos solo se ven en movimiento: pulsa Reproducir.',

  verify: 'Verificar',
  reload: 'Otro código',
  busy: 'Comprobando…',
  passed: '✓ OK',
  failed: 'Error',

  loading: 'Cargando la prueba…',
  prompt: 'Escribe los {length} dígitos que se mueven entre el ruido {description}.',
  pressVerify: 'Pulsa Verificar (o Intro otra vez) para enviar.',
  needDigits: 'Escribe los {length} dígitos, uno a uno.',
  typingRejected: 'No parece escrito a mano. Vacía el campo y escribe los dígitos uno a uno.',
  wrong: 'No es correcto. Aquí tienes otro código.',
  stagePassed: 'Ronda {done} superada. Ahora, la ronda {description}.',
  clickRejected: 'La comprobación del clic ha fallado. Vuelve a hacer clic.',
  tooFast: 'Ha sido muy rápido. Mira otra vez y vuelve a pulsar Verificar.',
  success: 'Verificado. Eres (probablemente) una persona.',
  expired: 'Ese código ha caducado. Aquí tienes otro.',
  timedOut: 'Se acabó el tiempo de este código. Pulsa Otro código.',
  networkError: 'Problema de conexión. Inténtalo de nuevo en un momento.',

  oneAtATime: 'Escribe los dígitos de uno en uno.',
  noPaste: 'Escribe los dígitos uno a uno: no se puede pegar ni arrastrar.',
  noAutocorrect: 'Desactiva la autocorrección y escribe los dígitos uno a uno.',
  plainDigits: 'Cambia el teclado a dígitos normales y escríbelos uno a uno.',

  doneTitle: 'Verificado',
  doneBody: 'Rondas superadas: {count}.',
  restart: 'Repetir',
  expiredTitle: 'La verificación ha caducado',
  expiredBody: 'Solo dura un rato. Vuelve a verificarte.',
  required: 'Completa primero esta comprobación.',
  alternative: '¿No puedes leerlo? Verifícate de otra forma',
  errorTitle: 'No se puede conectar con el servidor',
  errorBody: 'El servidor de verificación no ha respondido.',
  tooMany: 'Demasiados intentos. Inténtalo de nuevo en {seconds} s.',
  tryLater: 'Demasiados intentos. Inténtalo más tarde.',
  retry: 'Reintentar',

  stages: {
    mono: { label: 'B/N', description: 'en blanco y negro' },
    color: { label: 'Color', description: 'en color' }
  }
};

const fr = {
  title: 'Prouvez que vous êtes humain',
  subtitle: 'Lisez les chiffres qui se déplacent dans le bruit',
  progressLabel: 'Progression du test',
  canvasLabel: 'Bruit animé. Les chiffres ne sont visibles que lorsqu’ils bougent.',
  inputLabel: 'Les chiffres que vous voyez',
  zoomIn: 'Agrandir',
  zoomOut: 'Quitter la vue agrandie',
  pause: 'Pause',
  play: 'Lecture',
  paused: 'En pause. Les chiffres n’apparaissent qu’en mouvement : appuyez sur Lecture.',

  verify: 'Vérifier',
  reload: 'Autre code',
  busy: 'Vérification…',
  passed: '✓ OK',
  failed: 'Échec',

  loading: 'Chargement du test…',
  prompt: 'Tapez les {length} chiffres qui se déplacent dans le bruit {description}.',
  pressVerify: 'Appuyez sur Vérifier (ou encore sur Entrée) pour valider.',
  needDigits: 'Tapez les {length} chiffres, un par un.',
  typingRejected: 'La saisie ne semble pas manuelle. Videz le champ et tapez les chiffres un par un.',
  wrong: 'Ce n’est pas ça. Voici un nouveau code.',
  stagePassed: 'Étape {done} réussie. Place à l’étape {description}.',
  clickRejected: 'La vérification du clic a échoué. Cliquez de nouveau.',
  tooFast: 'C’était très rapide. Regardez encore, puis appuyez de nouveau sur Vérifier.',
  success: 'Vérifié. Vous êtes (probablement) humain.',
  expired: 'Ce code a expiré. En voici un nouveau.',
  timedOut: 'Le temps est écoulé pour ce code. Appuyez sur Autre code.',
  networkError: 'Problème de connexion. Réessayez dans un instant.',

  oneAtATime: 'Tapez un seul chiffre à la fois.',
  noPaste: 'Tapez les chiffres un par un : le collage et le dépôt sont désactivés.',
  noAutocorrect: 'Désactivez la correction automatique et tapez les chiffres un par un.',
  plainDigits: 'Passez le clavier en chiffres ordinaires et tapez-les un par un.',

  doneTitle: 'Vérifié',
  doneBody: 'Étapes réussies : {count}.',
  restart: 'Recommencer',
  expiredTitle: 'Vérification expirée',
  expiredBody: 'Elle n’est valable que peu de temps. Veuillez recommencer.',
  required: 'Terminez d’abord cette vérification.',
  alternative: 'Illisible ? Vérifiez autrement',
  errorTitle: 'Serveur injoignable',
  errorBody: 'Le serveur de vérification n’a pas répondu.',
  tooMany: 'Trop de tentatives. Réessayez dans {seconds} s.',
  tryLater: 'Trop de tentatives. Réessayez plus tard.',
  retry: 'Réessayer',

  stages: {
    mono: { label: 'N/B', description: 'en noir et blanc' },
    color: { label: 'Couleur', description: 'en couleur' }
  }
};

const it = {
  title: 'Dimostra di essere una persona',
  subtitle: 'Leggi le cifre che si muovono nel rumore',
  progressLabel: 'Avanzamento della prova',
  canvasLabel: 'Rumore animato. Le cifre si vedono solo mentre si muovono.',
  inputLabel: 'Le cifre che vedi',
  zoomIn: 'Ingrandisci',
  zoomOut: 'Esci dalla vista ingrandita',
  pause: 'Pausa',
  play: 'Riproduci',
  paused: 'In pausa. Le cifre si vedono solo in movimento: premi Riproduci.',

  verify: 'Verifica',
  reload: 'Nuovo codice',
  busy: 'Controllo…',
  passed: '✓ OK',
  failed: 'Non riuscito',

  loading: 'Caricamento della prova…',
  prompt: 'Scrivi le {length} cifre che si muovono nel rumore {description}.',
  pressVerify: 'Premi Verifica (o di nuovo Invio) per inviare.',
  needDigits: 'Scrivi tutte le {length} cifre, una alla volta.',
  typingRejected: 'Non sembra digitato a mano. Svuota il campo e scrivi le cifre una alla volta.',
  wrong: 'Non è corretto. Ecco un nuovo codice.',
  stagePassed: 'Fase {done} superata. Ora la fase {description}.',
  clickRejected: 'Il controllo del clic non è riuscito. Fai di nuovo clic.',
  tooFast: 'Sei andato molto veloce. Guarda ancora, poi premi di nuovo Verifica.',
  success: 'Verificato. Sei (probabilmente) una persona.',
  expired: 'Il codice è scaduto. Eccone uno nuovo.',
  timedOut: 'Tempo scaduto per questo codice. Premi Nuovo codice.',
  networkError: 'Problema di connessione. Riprova tra un momento.',

  oneAtATime: 'Scrivi una cifra alla volta.',
  noPaste: 'Scrivi le cifre una alla volta: non si può incollare né trascinare.',
  noAutocorrect: 'Disattiva la correzione automatica e scrivi le cifre una alla volta.',
  plainDigits: 'Passa alle cifre normali sulla tastiera e scrivile una alla volta.',

  doneTitle: 'Verificato',
  doneBody: 'Fasi superate: {count}.',
  restart: 'Ripeti',
  expiredTitle: 'Verifica scaduta',
  expiredBody: 'Vale solo per poco tempo. Ripeti la verifica.',
  required: 'Completa prima questo controllo.',
  alternative: 'Non riesci a leggere? Verifica in un altro modo',
  errorTitle: 'Server non raggiungibile',
  errorBody: 'Il server di verifica non ha risposto.',
  tooMany: 'Troppi tentativi. Riprova tra {seconds} s.',
  tryLater: 'Troppi tentativi. Riprova più tardi.',
  retry: 'Riprova',

  stages: {
    mono: { label: 'B/N', description: 'in bianco e nero' },
    color: { label: 'Colore', description: 'a colori' }
  }
};

const pt = {
  title: 'Prove que você é uma pessoa',
  subtitle: 'Leia os dígitos que se movem no ruído',
  progressLabel: 'Progresso do teste',
  canvasLabel: 'Ruído animado. Os dígitos só aparecem enquanto se movem.',
  inputLabel: 'Os dígitos que você vê',
  zoomIn: 'Ampliar',
  zoomOut: 'Sair da visualização ampliada',
  pause: 'Pausar',
  play: 'Reproduzir',
  paused: 'Em pausa. Os dígitos só aparecem em movimento: pressione Reproduzir.',

  verify: 'Verificar',
  reload: 'Novo código',
  busy: 'Verificando…',
  passed: '✓ OK',
  failed: 'Falhou',

  loading: 'Carregando o teste…',
  prompt: 'Digite os {length} dígitos que se movem no ruído {description}.',
  pressVerify: 'Pressione Verificar (ou Enter de novo) para enviar.',
  needDigits: 'Digite todos os {length} dígitos, um de cada vez.',
  typingRejected: 'Isso não pareceu digitado. Limpe o campo e digite os dígitos um a um.',
  wrong: 'Não é isso. Aqui está um novo código.',
  stagePassed: 'Etapa {done} concluída. Agora, a etapa {description}.',
  clickRejected: 'A verificação do clique falhou. Clique novamente.',
  tooFast: 'Foi muito rápido. Olhe de novo e pressione Verificar outra vez.',
  success: 'Verificado. Você é (provavelmente) uma pessoa.',
  expired: 'Esse código expirou. Aqui está um novo.',
  timedOut: 'O tempo deste código acabou. Pressione Novo código.',
  networkError: 'Problema de conexão. Tente de novo em instantes.',

  oneAtATime: 'Digite um dígito de cada vez.',
  noPaste: 'Digite os dígitos um a um: colar e arrastar estão desativados.',
  noAutocorrect: 'Desative a correção automática e digite os dígitos um a um.',
  plainDigits: 'Mude o teclado para dígitos comuns e digite-os um a um.',

  doneTitle: 'Verificado',
  doneBody: 'Etapas concluídas: {count}.',
  restart: 'Repetir',
  expiredTitle: 'A verificação expirou',
  expiredBody: 'Ela vale por pouco tempo. Verifique novamente.',
  required: 'Conclua esta verificação primeiro.',
  alternative: 'Não consegue ler? Verifique de outra forma',
  errorTitle: 'Não foi possível acessar o servidor',
  errorBody: 'O servidor de verificação não respondeu.',
  tooMany: 'Muitas tentativas. Tente de novo em {seconds} s.',
  tryLater: 'Muitas tentativas. Tente mais tarde.',
  retry: 'Tentar de novo',

  stages: {
    mono: { label: 'P/B', description: 'em preto e branco' },
    color: { label: 'Cor', description: 'em cores' }
  }
};

export const LOCALES = Object.freeze({ en: DEFAULT_MESSAGES, de, es, fr, it, pt });

/** The key of LOCALES that fits a language tag ('pt-BR' → 'pt'); 'en' when none does. */
export function matchLocale(tag) {
  const language = String(tag ?? '')
    .toLowerCase()
    .split(/[-_]/)[0];
  return Object.prototype.hasOwnProperty.call(LOCALES, language) ? language : 'en';
}
