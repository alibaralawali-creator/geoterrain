# GéoTerrain

Application web (PC et téléphone) pour placer des bornes sur une carte satellite, calculer les superficies des parcelles et générer un **rapport de levé topographique PDF**.

## Fonctions

- **Coller une liste** de coordonnées telle quelle (WhatsApp, SMS, notes) : noms de terrains, bornes A, B, C…, coordonnées en degrés-minutes-secondes, décimales ou UTM. Les fautes courantes (`*` au lieu de `°`, virgules décimales, points parasites) sont corrigées.
- **Saisie manuelle** point par point (DMS, décimal ou UTM), ajout en touchant la carte, ou depuis la position GPS du téléphone.
- **Carte** satellite par défaut, avec bascule Satellite + noms, Plan (OpenStreetMap), Topographique, Clair. Longueurs des côtés, outil de mesure.
- **Calculs** : superficie (m², ha-a-ca), périmètre, longueurs, gisements (degrés et grades), angles intérieurs, centroïde, emprise, compacité, incertitude sur la surface.
- **Contrôles** : concordance DMS ↔ UTM avec diagnostic de l'erreur probable, contour qui se croise, bornes en double, chevauchements et distances entre parcelles.
- **Rapport PDF** : identification, plan de situation, tableau récapitulatif, vue d'ensemble satellite, fiche par parcelle (plan à l'échelle avec quadrillage UTM, nord, échelle graphique, tableaux des bornes et des côtés), méthodologie et bloc de certification.
- **Exports** : KML (Google Earth), GeoJSON, CSV (Excel), sauvegarde et ouverture de projet.

Les données restent dans le navigateur de l'utilisateur (stockage local) ; rien n'est envoyé à un serveur.

## Technique

Site statique (HTML/CSS/JS), sans compilation. Bibliothèques : Leaflet, jsPDF, jsPDF-AutoTable. Imagerie : Esri World Imagery. Système : WGS 84 / UTM (zone détectée automatiquement, 32N pour Maradi).
