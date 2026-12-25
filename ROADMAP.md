# 🚀 Feuille de route — GardeTicket

Voici les idées envisagées pour les prochaines versions de **GardeTicket** (toujours **100 % gratuit, open source et local**, sans serveur ni compte).

*Ces pistes ne sont pas encore planifiées à une date précise : elles évolueront selon les besoins et le temps disponible.*

## Petites nouveautés (utiles et rapides)

- **Sauvegarde chiffrée par mot de passe** : protéger le fichier (`.json` / `.txt`) via l'API Web Crypto du navigateur avant envoi vers un cloud.
- **Verrouillage de l'application (code PIN)** : petit écran de verrouillage local pour protéger l'accès aux tickets.
- **Ancres directes dans `aide.html`** : ajouter un `id` propre sur chaque rubrique du mode d'emploi pour partager des liens précis (ex. `/aide.html#ocr`).
- **Graphiques visuels dans les *Stats*** : barres ou courbes en SVG (sans dépendance) pour suivre l'évolution des courses et du carburant mois par mois.
- **Mode compact et tri personnalisable** : trier les tickets par date, montant ou magasin dans chaque onglet.

## Grosses nouveautés (toujours sans serveur)

- **Lecture OCR des PDF** : convertir la 1re page d'une facture PDF en image via PDF.js (chargé à la demande) puis lancer Tesseract.js dessus.
- **Recherche dans le texte des tickets (OCR indexé)** : sauvegarder le texte lu par l'OCR dans IndexedDB pour retrouver un ticket par un mot présent sur le reçu.
- **Scanner de code-barres / QR code** : lire le code-barres d'un produit (numéro de série) ou le QR code d'un ticket via la caméra.
- **Synchronisation chiffrée via WebDAV (Nextcloud)** : permettre d'envoyer et récupérer la sauvegarde en un clic sur son propre serveur Nextcloud/WebDAV.
- **Mode multi-véhicules dans *Carburant*** : séparer les pleins, le kilométrage et la conso (`L/100 km`) par véhicule.

---

Une idée ou un besoin ? N'hésite pas à ouvrir une proposition sur GitHub ou Gitea !
