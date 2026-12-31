// What the Android app tells its user after an update (issue #94).
//
// One entry per change the app's user sees, newest first, with a short
// sentence in English and in French, written for the user: not a pull
// request's title. Add the new entry at the top of the list, with an id
// of its own that never changes; never put a version number here: the
// version is chosen when the app is published, after the merge.
// At its first start after an update, the app lists the entries it has
// not shown yet; at the first start after an install, none.

export interface WhatsNewChange {
  /** Stays the same forever: the app records the ids it has shown. */
  id: string;
  en: string;
  fr: string;
}

export const WHATS_NEW: WhatsNewChange[] = [
  {
    id: 'crop-stays-on-its-photo',
    en: 'While you crop a photo, a tap beside it no longer changes another photo.',
    fr: "Pendant que vous recadrez une photo, un appui à côté ne modifie plus une autre photo.",
  },
  {
    id: 'toolbar-text-new-in-english',
    en: 'In English, the toolbar now reads Text and New instead of French words.',
    fr: 'En anglais, la barre d’outils affiche maintenant Text et New au lieu de mots français.',
  },
  {
    id: 'contrast-slider-works',
    en: 'The Contrast slider now changes the photo, on screen and in the saved image.',
    fr: "Le curseur Contraste modifie maintenant la photo, à l'écran et dans l'image enregistrée.",
  },
  {
    id: 'text-editor-buttons-on-screen',
    en: 'The text editor now shows Apply and Cancel as soon as it opens.',
    fr: "L'éditeur de texte affiche maintenant Appliquer et Annuler dès son ouverture.",
  },
  {
    id: 'whats-new-window',
    en: 'After an update, the app now tells you what is new.',
    fr: "Après une mise à jour, l'application vous dit maintenant ce qui est nouveau.",
  },
];
