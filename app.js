import { fixExport } from './lib/fixer.js';
import { zoneOffset } from './lib/exif.js';

const T = {
  en: {},
  fr: {
    brand: 'Photo dates, back',
    h1: 'Votre téléchargement Instagram ou Facebook a mis toutes vos photos à la date d’aujourd’hui ? Corrigez-le ici.',
    lead: 'Déposez le ou les fichiers zip reçus de Meta. Chaque photo et vidéo retrouve la date et l’heure de sa publication ou de sa prise de vue, et le lieu quand Meta l’a gardé. Tout se passe dans cet onglet : rien n’est envoyé.',
    dropHere: 'Déposez ici le(s) zip de l’export ou le dossier décompressé',
    pickZip: 'Choisir les fichiers zip', pickDir: 'Choisir un dossier',
    allParts: 'Si Meta a découpé votre téléchargement en plusieurs parties, ajoutez-les toutes en même temps.',
    tz: 'Fuseau horaire des dates :', captions: 'Copier la légende du post dans la description de la photo',
    save: 'Télécharger les photos corrigées (.zip)',
    next: 'Décompressez-le puis importez le dossier dans Google Photos, Apple Photos ou votre ordinateur : tout retrouve sa vraie date.',
    howTitle: 'Obtenir votre téléchargement chez Meta (5 minutes, puis une attente)',
    how1: 'Ouvrez l’Espace Comptes : Instagram ou Facebook → Paramètres → Espace Comptes → Vos informations et autorisations → Télécharger vos informations.',
    how2: 'Choisissez « Télécharger sur l’appareil », le compte, « Toutes les informations disponibles » (ou seulement Publications, Stories, Reels, Messages), période « Depuis le début ».',
    how3: '<b>Format : JSON</b> (pas HTML), qualité des médias : Élevée. Puis « Créer les fichiers ».',
    how4: 'Meta vous écrit quand c’est prêt (de quelques minutes à quelques jours). Téléchargez toutes les parties, puis déposez-les ici.',
    whyTitle: 'Pourquoi les dates sont-elles fausses ?',
    why: 'Meta retire la date des fichiers photo et la garde dans des fichiers JSON à part. Les téléphones et les applis photo ne lisent que le fichier : tout s’affiche au jour du téléchargement. Cette page lit le JSON de Meta et réécrit la date dans chaque fichier (EXIF pour les photos, date de création pour les vidéos), avec votre fuseau horaire.',
    privTitle: 'Est-ce privé ?',
    priv: 'Oui. La page est du simple HTML et JavaScript ; vos fichiers sont lus par votre navigateur et ne quittent jamais votre appareil. Pas de compte, pas d’envoi, pas de cookies ; seulement un compteur anonyme de pages vues. Une fois la page chargée, elle fonctionne même hors connexion.',
    whatTitle: 'Qu’est-ce qui est corrigé ?',
    what: 'Photos JPEG : date de prise de vue, fuseau horaire et GPS (quand Meta l’a gardé), légende en description. Vidéos MP4/MOV : date de création. Autres formats (WEBP, PNG, HEIC) : la date du fichier dans le zip. Les photos qui ont déjà leur propre date ne sont pas modifiées. Les fichiers sans date dans le JSON de Meta vont dans un dossier « undated ». Fonctionne avec les téléchargements Instagram, Facebook, Messenger et Threads, et avec Google Takeout (Google Photos).',
    gTitle: 'Aussi pour Google Photos (Takeout)',
    g: 'Google Takeout fait pareil : les dates sont dans des fichiers .json à côté de chaque photo (IMG_1234.jpg.supplemental-metadata.json et ses formes raccourcies). Déposez ici tous les zip Takeout ou le dossier Takeout. La page retrouve le fichier de chaque photo, y compris les copies numérotées comme IMG_1234(1).jpg, les copies retouchées (-modifié, -edited…), les noms raccourcis par Google et les vidéos des Live Photos, puis réécrit la date, le lieu et la description de la même façon.',
    sTitle: 'Aussi pour les Souvenirs Snapchat',
    s: 'Le téléchargement « Mes données » de Snapchat donne des photos et vidéos sans date ni lieu ; la date et le lieu sont dans json/memories_history.json. Demandez-le sur accounts.snapchat.com → Mes données, en cochant <b>« Exporter vos Souvenirs »</b>, puis déposez ici tous les zip (mydata~….zip). Chaque souvenir retrouve sa date, son heure et son lieu (photos JPEG : EXIF et GPS ; vidéos : date de création). Les médias des discussions (chat_media) reçoivent leur jour. <b>Ce que la page ne fait pas :</b> elle n’incruste pas les légendes, autocollants et dessins (le fichier -overlay.png reste à côté de sa photo, avec la même date) ; elle ne télécharge rien chez Snapchat : si votre export ne contient que des liens, redemandez-le avec les Souvenirs. Les heures sont données dans le fuseau choisi ci-dessus, pas forcément celui du lieu de la photo. <a href="snapchat-memories-dates/">Guide : garder les vraies dates avant la limite de 5 Go</a>',
    foot: 'Gratuit et open source. Sans lien avec Meta, Instagram, Facebook, Google ou Snap.', source: 'Code source',
    reading: 'Lecture des fichiers…', json: 'Lecture des dates', media: 'Correction des photos et vidéos', zip: 'Préparation du zip',
    done: (r) => `${r.exif + r.video + r.fileDateOnly + r.kept} fichiers sur ${r.media} datés.`,
    lines: (r) => [
      `${r.exif} photos avec date${r.gps ? `, dont ${r.gps} avec le lieu` : ''}`,
      `${r.video} vidéos avec date`,
      r.fileDateOnly ? `${r.fileDateOnly} autres fichiers (WEBP, PNG…) : date du fichier seulement` : '',
      r.kept ? `${r.kept} photos avaient déjà leur date : inchangées` : '',
      r.undated ? `${r.undated} fichiers sans date dans l’export : dossier « undated »` : '',
      ...snapLines(r, {
        exact: (n) => `Snapchat : ${n} souvenirs à leur heure exacte`,
        day: (n) => `${n} fichiers Snapchat datés au jour seulement (heure inconnue : 12:00)`,
        overlay: (n) => `${n} calques de légende/autocollants gardés à part (fichier PNG à côté de la photo, non incrustés)`,
        missing: (n) => `${n} souvenirs listés par Snapchat ne sont pas dans les fichiers ajoutés (ajoutez toutes les parties zip)`,
      }),
    ],
    linksOnly: 'Ce téléchargement Snapchat ne contient pas vos Souvenirs, seulement des liens vers Snapchat (cette page ne les télécharge pas). Redemandez « Mes données » en cochant « Exporter vos Souvenirs », puis déposez ici tous les zip.',
    noJson: 'Aucun fichier JSON trouvé. Votre export est sans doute au format HTML : redemandez-le au format JSON (étape 3 ci-dessous).',
    noMedia: 'Aucune photo ni vidéo trouvée dans ces fichiers. Avez-vous ajouté toutes les parties ?',
    error: 'Erreur : ',
  },
  de: {
    brand: 'Photo dates, back',
    h1: 'Dein Instagram- oder Facebook-Download zeigt alle Fotos mit dem heutigen Datum? Hier reparierst du das.',
    lead: 'Zieh die ZIP-Datei(en) von Meta hierher. Jedes Foto und Video bekommt Datum und Uhrzeit der Aufnahme oder Veröffentlichung zurück, und den Ort, wenn Meta ihn gespeichert hat. Alles läuft in diesem Tab: Nichts wird hochgeladen.',
    dropHere: 'Export-ZIP(s) oder den entpackten Ordner hierher ziehen',
    pickZip: 'ZIP-Dateien wählen', pickDir: 'Ordner wählen',
    allParts: 'Wenn Meta deinen Download in mehrere Teile aufgeteilt hat, füge alle auf einmal hinzu.',
    tz: 'Zeitzone für die Daten:', captions: 'Beitragstext in die Bildbeschreibung übernehmen',
    save: 'Reparierte Fotos herunterladen (.zip)',
    next: 'Entpacken und den Ordner in Google Fotos, Apple Fotos oder auf den Computer importieren: Alles steht wieder am richtigen Tag.',
    howTitle: 'So bekommst du deinen Download von Meta (5 Minuten, dann warten)',
    how1: 'Kontenübersicht öffnen: Instagram oder Facebook → Einstellungen → Kontenübersicht → Deine Informationen und Berechtigungen → Deine Informationen herunterladen.',
    how2: '„Auf Gerät herunterladen“ wählen, das Konto, „Alle verfügbaren Informationen“ (oder nur Beiträge, Stories, Reels, Nachrichten), Zeitraum „Gesamter Zeitraum“.',
    how3: '<b>Format: JSON</b> (nicht HTML), Medienqualität: Hoch. Dann „Dateien erstellen“.',
    how4: 'Meta schreibt dir, wenn es fertig ist (Minuten bis einige Tage). Alle Teile herunterladen und hier ablegen.',
    whyTitle: 'Warum sind die Daten falsch?',
    why: 'Meta entfernt das Datum aus den Fotodateien und speichert es in separaten JSON-Dateien. Handys und Foto-Apps lesen nur die Datei, also erscheint alles am Tag des Downloads. Diese Seite liest Metas JSON und schreibt das Datum zurück in jede Datei (EXIF bei Fotos, Erstellungszeit bei Videos), in deiner Zeitzone.',
    privTitle: 'Ist das privat?',
    priv: 'Ja. Die Seite ist reines HTML und JavaScript; deine Dateien liest dein eigener Browser, sie verlassen nie dein Gerät. Kein Konto, kein Upload, keine Cookies; nur ein anonymer Zähler der Seitenaufrufe. Nach dem Laden funktioniert die Seite auch offline.',
    whatTitle: 'Was wird repariert?',
    what: 'JPEG-Fotos: Aufnahmedatum, Zeitzone und GPS (wenn Meta es behalten hat), Beitragstext als Beschreibung. MP4/MOV-Videos: Erstellungsdatum. Andere Formate (WEBP, PNG, HEIC): das Dateidatum im ZIP. Fotos mit eigenem Aufnahmedatum bleiben unverändert. Dateien ohne Datum in Metas JSON landen im Ordner „undated“. Funktioniert mit Downloads von Instagram, Facebook, Messenger und Threads sowie mit Google Takeout (Google Fotos).',
    gTitle: 'Auch für Google Fotos (Takeout)',
    g: 'Google Takeout macht es genauso: Die Daten stehen in .json-Dateien neben jedem Foto (IMG_1234.jpg.supplemental-metadata.json und gekürzte Formen). Zieh alle Takeout-ZIPs oder den Takeout-Ordner hierher. Die Seite findet die Datei zu jedem Foto, auch nummerierte Kopien wie IMG_1234(1).jpg, bearbeitete Kopien (-bearbeitet, -edited…), von Google gekürzte Namen und Live-Photo-Videos, und schreibt Datum, Ort und Beschreibung genauso zurück.',
    sTitle: 'Auch für Snapchat-Erinnerungen',
    s: 'Der Snapchat-Download „Meine Daten“ liefert Fotos und Videos ohne Datum und Ort; beides steht in json/memories_history.json. Fordere ihn auf accounts.snapchat.com → Meine Daten an, mit Häkchen bei <b>„Erinnerungen exportieren“</b>, und zieh dann alle ZIPs (mydata~….zip) hierher. Jede Erinnerung bekommt Datum, Uhrzeit und Ort zurück (JPEG-Fotos: EXIF und GPS; Videos: Erstellungszeit). Medien aus Chats (chat_media) bekommen ihren Tag. <b>Was die Seite nicht macht:</b> Sie brennt Texte, Sticker und Zeichnungen nicht ein (die -overlay.png bleibt neben ihrem Foto, mit demselben Datum); sie lädt nichts von Snapchat herunter: Enthält dein Export nur Links, fordere ihn mit den Erinnerungen neu an. Die Uhrzeiten stehen in der oben gewählten Zeitzone, nicht unbedingt in der des Aufnahmeorts. <a href="snapchat-memories-dates/">Anleitung: echte Daten vor der 5-GB-Grenze sichern</a>',
    foot: 'Kostenlos und Open Source. Keine Verbindung zu Meta, Instagram, Facebook, Google oder Snap.', source: 'Quellcode',
    reading: 'Dateien werden gelesen…', json: 'Datumsangaben lesen', media: 'Fotos und Videos reparieren', zip: 'ZIP vorbereiten',
    done: (r) => `${r.exif + r.video + r.fileDateOnly + r.kept} von ${r.media} Dateien datiert.`,
    lines: (r) => [
      `${r.exif} Fotos mit Datum${r.gps ? `, davon ${r.gps} mit Ort` : ''}`,
      `${r.video} Videos mit Datum`,
      r.fileDateOnly ? `${r.fileDateOnly} andere Dateien (WEBP, PNG…): nur Dateidatum` : '',
      r.kept ? `${r.kept} Fotos hatten schon ein Datum: unverändert` : '',
      r.undated ? `${r.undated} Dateien ohne Datum im Export: Ordner „undated“` : '',
      ...snapLines(r, {
        exact: (n) => `Snapchat: ${n} Erinnerungen mit genauer Uhrzeit`,
        day: (n) => `${n} Snapchat-Dateien nur mit Tag datiert (Uhrzeit unbekannt: 12:00)`,
        overlay: (n) => `${n} Text-/Sticker-Ebenen separat behalten (PNG neben dem Foto, nicht eingebrannt)`,
        missing: (n) => `${n} von Snapchat gelistete Erinnerungen fehlen in den gewählten Dateien (alle ZIP-Teile hinzufügen)`,
      }),
    ],
    linksOnly: 'Dieser Snapchat-Download enthält deine Erinnerungen nicht, nur Links zu Snapchat (diese Seite lädt sie nicht herunter). Fordere „Meine Daten“ neu an, mit Häkchen bei „Erinnerungen exportieren“, und zieh dann alle ZIPs hierher.',
    noJson: 'Keine JSON-Dateien gefunden. Dein Export ist wohl im HTML-Format: Fordere ihn im JSON-Format neu an (Schritt 3 unten).',
    noMedia: 'Keine Fotos oder Videos in diesen Dateien. Hast du alle Teile hinzugefügt?',
    error: 'Fehler: ',
  },
};
function snapLines(r, w) {
  const s = r.snapStats;
  if (!s) return [];
  const exact = s.id + s.time + s.day;
  return [exact ? w.exact(exact) : '', s.dayOnly ? w.day(s.dayOnly) : '', s.overlays ? w.overlay(s.overlays) : '', s.missing ? w.missing(s.missing) : ''];
}
const EN = {
  reading: 'Reading files…', json: 'Reading the dates', media: 'Fixing photos and videos', zip: 'Preparing the zip',
  done: (r) => `${r.exif + r.video + r.fileDateOnly + r.kept} of ${r.media} files dated.`,
  lines: (r) => [
    `${r.exif} photos dated${r.gps ? `, ${r.gps} of them with the place` : ''}`,
    `${r.video} videos dated`,
    r.fileDateOnly ? `${r.fileDateOnly} other files (WEBP, PNG…): file date only` : '',
    r.kept ? `${r.kept} photos already had their date: left as they were` : '',
    r.undated ? `${r.undated} files with no date in the export: in the "undated" folder` : '',
    ...snapLines(r, {
      exact: (n) => `Snapchat: ${n} memories at their exact time`,
      day: (n) => `${n} Snapchat files dated to the day only (time unknown: 12:00)`,
      overlay: (n) => `${n} caption/sticker overlays kept apart (PNG next to the photo, not burned in)`,
      missing: (n) => `${n} memories listed by Snapchat are not in the files you added (add every zip part)`,
    }),
  ],
  linksOnly: 'This Snapchat download does not contain your Memories, only links to Snapchat (this page does not download them). Request My Data again with "Export your Memories" ticked, then drop all the zips here.',
  noJson: 'No JSON files found. Your export is probably in HTML format: request it again in JSON format (step 3 below).',
  noMedia: 'No photos or videos found in these files. Did you add every part?',
  error: 'Error: ',
};
// English strings come from the HTML itself
for (const el of document.querySelectorAll('[data-t]')) EN[el.dataset.t] = el.innerHTML;
T.en = EN;

let lang = (localStorage.getItem('lang') || navigator.language || 'en').slice(0, 2);
if (!T[lang]) lang = 'en';
const t = (k) => (T[lang][k] ?? EN[k]);
const $ = (id) => document.getElementById(id);

function applyLang() {
  document.documentElement.lang = lang;
  $('lang').value = lang;
  for (const el of document.querySelectorAll('[data-t]')) el.innerHTML = t(el.dataset.t);
  if (lastReport) showReport(lastReport);
}
$('lang').onchange = (e) => { lang = e.target.value; localStorage.setItem('lang', lang); applyLang(); };

// time zones
const here = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : [here];
for (const z of zones.includes(here) ? zones : [here, ...zones]) {
  const o = document.createElement('option'); o.value = o.textContent = z; if (z === here) o.selected = true; $('tz').append(o);
}

let lastReport = null, lastUrl = null, busy = false;

function setProgress(phase, done, total) {
  $('progress').style.display = 'block';
  $('bar').style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
  $('status').textContent = `${t(phase)}… ${total > 1 && phase !== 'zip' ? `${done}/${total}` : ''}`;
}

function showReport(r) {
  const lines = t('lines')(r).filter(Boolean).map((l) => `<li>${l}</li>`).join('');
  const warn = r.failed.length ? `<p class="warn">${r.failed.length} ✗: ${r.failed.slice(0, 3).join('; ')}</p>` : '';
  $('summary').innerHTML = `<p class="ok"><b>${t('done')(r)}</b></p><ul>${lines}</ul>${warn}`;
}

async function run(inputs) {
  if (busy || !inputs.length) return;
  busy = true;
  $('result').style.display = 'none';
  $('status').textContent = t('reading');
  try {
    const zone = $('tz').value;
    const { zip, report } = await fixExport(inputs, {
      captions: $('captions').checked,
      offsetFor: (u) => zoneOffset(zone, u),
      onProgress: (p, d, n) => setProgress(p, d, n),
    });
    $('progress').style.display = 'none';
    if (!report.json && !report.snap && !report.snapFiles) { $('status').innerHTML = `<span class="warn">${t('noJson')}</span>`; return; }
    if (report.snapLinksOnly) { $('status').innerHTML = `<span class="warn">${t('linksOnly')}</span>`; if (!report.media) return; }
    if (!report.media) { $('status').innerHTML = `<span class="warn">${t('noMedia')}</span>`; return; }
    lastReport = report;
    showReport(report);
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(zip);
    $('save').onclick = () => {
      const a = document.createElement('a'); a.href = lastUrl; a.download = 'photos-dated.zip'; document.body.append(a); a.click(); a.remove();
    };
    if (!report.snapLinksOnly) $('status').textContent = '';
    $('result').style.display = 'block';
  } catch (e) {
    $('progress').style.display = 'none';
    $('status').innerHTML = `<span class="warn">${t('error')}${e.message}</span>`;
  } finally { busy = false; }
}

const fromFiles = (list) => [...list].map((f) => ({ path: f.webkitRelativePath || f.name, blob: f }));
$('pickZip').onclick = () => $('zipInput').click();
$('pickDir').onclick = () => $('dirInput').click();
$('zipInput').onchange = (e) => run(fromFiles(e.target.files));
$('dirInput').onchange = (e) => run(fromFiles(e.target.files));

// drag and drop, folders included
async function entriesToFiles(entry, prefix = '') {
  if (entry.isFile) return [await new Promise((res, rej) => entry.file((f) => res({ path: prefix + f.name, blob: f }), rej))];
  const reader = entry.createReader(); const all = [];
  for (;;) { const batch = await new Promise((res, rej) => reader.readEntries(res, rej)); if (!batch.length) break; all.push(...batch); }
  return (await Promise.all(all.map((e) => entriesToFiles(e, prefix + entry.name + '/')))).flat();
}
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', async (e) => {
  e.preventDefault(); drop.classList.remove('over');
  const items = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  const files = items.length ? (await Promise.all(items.map((en) => entriesToFiles(en)))).flat() : fromFiles(e.dataTransfer.files);
  run(files);
});

applyLang();
