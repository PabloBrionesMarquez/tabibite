/* ============================================================
   VIGILANTE · archivo aparte, en el mismo Apps Script de tu hoja
   (Extensiones → Apps Script → «+» junto a Archivos → Secuencia de comandos →
    llámalo Vigilante → pega todo esto → Guardar → elige instalarVigilante → Ejecutar)

   Cada 10 minutos, desde los servidores de Google (fuera de España, así que no le afectan
   los bloqueos de LaLiga), abre tu web y te manda un email:
   - si deja de responder dos veces seguidas (20 minutos),
   - cuando vuelve a funcionar,
   - si la copia de tu lista lleva más de 2 horas sin actualizarse,
   - si tu servidor dice que su IP aparece en las listas de bloqueo.
   Como mucho un email de cada tipo cada 6 horas.
   ============================================================ */

var VIGILANTE_WEB = 'https://tabibite.com';

function instalarVigilante() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'vigilarWeb') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('vigilarWeb').timeBased().everyMinutes(10).create();
  vigilarWeb();
  Logger.log('Vigilante instalado: mira ' + VIGILANTE_WEB + ' cada 10 minutos.');
}

function vigilarWeb() {
  var P = PropertiesService.getScriptProperties(), problemas = [], estado = null;
  try {
    var r = UrlFetchApp.fetch(VIGILANTE_WEB + '/estado', { muteHttpExceptions: true, followRedirects: true });
    if (r.getResponseCode() !== 200) throw new Error('respondió ' + r.getResponseCode());
    estado = JSON.parse(r.getContentText());
    var w = UrlFetchApp.fetch(VIGILANTE_WEB + '/', { muteHttpExceptions: true });
    if (w.getResponseCode() !== 200) throw new Error('la portada respondió ' + w.getResponseCode());
  } catch (e) {
    var fallos = (+P.getProperty('VIG_FALLOS') || 0) + 1;
    P.setProperty('VIG_FALLOS', String(fallos));
    if (fallos >= 2) vigAvisar_('caida', 'TabiBite no responde',
      'Tu web (' + VIGILANTE_WEB + ') no responde desde hace unos ' + (fallos * 10) + ' minutos.\n\nError: ' + e.message +
      '\n\nEl servidor se reinicia solo en la mayoría de los casos. Si en 30 minutos no vuelve, avisa a Claude con este email.');
    return;
  }
  if ((+P.getProperty('VIG_FALLOS') || 0) >= 2) vigAvisar_('vuelve', 'TabiBite vuelve a funcionar', 'Tu web vuelve a responder con normalidad.', true);
  P.setProperty('VIG_FALLOS', '0');
  if (estado.ultimaCopia && Date.now() - Date.parse(estado.ultimaCopia) > 2 * 3600 * 1000) problemas.push(['copia', 'La copia de tu lista no se actualiza',
    'La última copia de tu hoja es del ' + estado.ultimaCopia + '. La web sigue funcionando con esa copia, pero no recoge tus cambios.' +
    (estado.alerta ? '\n\nMotivo probable: la hoja trae muchos menos sitios que antes (' + JSON.stringify(estado.alerta) + '). ¿Has borrado algo sin querer?' : '')]);
  var b = estado.servidor && estado.servidor.bloqueo;
  if (b && b.listada === true) problemas.push(['bloqueo', 'La IP de TabiBite aparece en las listas de bloqueo',
    'Tu servidor dice que su IP (' + (b.ipsListadas || []).join(', ') + ') aparece en las listas de IPs bloqueadas durante el fútbol.\nMira la guía, «Qué puede fallar».']);
  problemas.forEach(function (p) { vigAvisar_(p[0], p[1], p[2]); });
}

function vigAvisar_(tipo, asunto, texto, siempre) {
  var P = PropertiesService.getScriptProperties(), clave = 'VIG_AVISO_' + tipo, ultimo = +P.getProperty(clave) || 0;
  if (!siempre && Date.now() - ultimo < 6 * 3600 * 1000) return;
  P.setProperty(clave, String(Date.now()));
  var para = P.getProperty('EMAIL_AVISOS') || Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({ to: para, subject: '[TabiBite] ' + asunto, body: texto + '\n\n' + VIGILANTE_WEB, name: 'TabiBite · vigilante' });
}
