# GéoTerrain

Application web (PC et téléphone) pour placer des bornes sur une carte satellite, calculer les superficies des parcelles et générer un **rapport de levé topographique PDF**. Disponible en français et en anglais.

👉 **https://alibaralawali-creator.github.io/geoterrain/**

## Utilisation en 3 étapes

1. **Nouveau levé** → coller la liste de coordonnées telle qu'elle a été reçue (WhatsApp, SMS, notes).
2. **Voir** les parcelles sur la carte satellite, avec superficies, longueurs et contrôles.
3. **Rapport** → générer le PDF, puis le partager (WhatsApp, e-mail…) ou le télécharger.

## Fonctions

- **Plusieurs levés** enregistrés, avec recherche, duplication et suppression (annulable).
- **Collage intelligent** : noms de terrains, bornes A, B, C…, coordonnées en degrés-minutes-secondes, décimales ou UTM. Les fautes courantes (`*` au lieu de `°`, virgules décimales, points parasites) sont corrigées. Aperçu en direct avant import.
- **Saisie d'une borne** : DMS, décimal ou UTM, ou position GPS du téléphone (mode terrain).
- **Carte** satellite par défaut, avec Satellite + noms, Plan, Topographique, Clair. Longueurs des côtés, mesure de distance et de surface, déplacement des bornes au doigt, « Ma position ». Sur PC la carte est toujours à droite ; sur téléphone elle a son propre onglet.
- **Calculs** : superficie (m², ha a ca), périmètre, longueurs, gisements (degrés et grades), angles intérieurs, centroïde, emprise, compacité, incertitude sur la surface.
- **Contrôles en langage simple** : concordance DMS / UTM avec correction en un geste, contour qui se croise (réordonnancement automatique), bornes en double, chevauchements et distances entre parcelles.
- **Rapport PDF** : en-tête avec logo, identification de l'opérateur, plan de situation, tableau récapitulatif, vue d'ensemble satellite, fiche par parcelle (plan à l'échelle avec quadrillage UTM, nord, échelle graphique, tableaux des bornes et des côtés, image satellite), méthodologie, certification avec cachet. Le profil, le logo et le cachet sont facultatifs.
- **Exports** : KML (Google Earth), GeoJSON, CSV (Excel), sauvegarde complète et restauration.
- **Thème** automatique (clair/sombre selon le téléphone) ou forcé ; **langue** automatique, français ou anglais.
- **Installable** sur l'écran d'accueil et utilisable hors ligne (la carte satellite nécessite internet).

Les données restent dans le navigateur de l'utilisateur (stockage local) ; rien n'est envoyé à un serveur.

## Technique

Site statique (HTML/CSS/JS), sans compilation : `index.html`, `css/app.css`, `js/` (`i18n`, `icons`, `geo`, `parser`, `pdf`, `app`), `sw.js` (hors ligne). Bibliothèques : Leaflet, jsPDF, jsPDF-AutoTable. Imagerie : Esri World Imagery. Système : WGS 84 / UTM (zone détectée automatiquement, 32N pour Maradi).
