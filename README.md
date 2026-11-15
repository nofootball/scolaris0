# Scolaris — SaaS de gestion scolaire multi-établissements + BI

Projet pratique *Cloud et Big Data*. Application web SaaS **multi-utilisateurs** (7 profils) et **multi-écoles** (données isolées par établissement), avec un module **Business Intelligence & Aide à la Décision** de 10 tableaux de bord.

Charte graphique : bleu marine & blanc cassé, inspirée des registres scolaires (Fraunces + Instrument Sans).

## Fonctionnalités

| Domaine | Contenu |
|---|---|
| Plateforme SaaS | Super administrateur : création / modification / suspension d'établissements, vue consolidée, bascule entre écoles |
| Scolarité | Dossiers élèves (état civil, parents, médical), pré-inscription en ligne validée par l'administration, affectation automatique selon l'âge et contrôle des effectifs, import/export CSV |
| Organisation | Classes, matières (coefficients), salles, enseignants, affectations matière ↔ enseignant ↔ classe, comptes utilisateurs |
| Emploi du temps | Grille hebdomadaire par classe / enseignant / salle, **détection des conflits** (enseignant, salle, classe) |
| Évaluations | Contrôles, devoirs surveillés, examens, oraux de synthèse ; saisie des notes ; moyennes pondérées par coefficients ; rang ; **bulletins PDF** |
| Devoirs | Publication avec pièces jointes, dépôt par l'élève (remplaçable avant échéance), statut rendu / en retard / noté, notation + commentaire, corrigé visible après la date de remise, « vu » par le parent, notifications |
| Calendrier | Vue mois / semaine agrégeant devoirs, contrôles, DS, examens, oraux, vacances, réunions, sorties |
| Absences | Appel par classe, retards, justification en ligne par les parents, notifications |
| Finances | Grille tarifaire, paiements (espèces, virement, mobile money, chèque), **reçu PDF + message automatique au parent** (montant, date, mode, solde, lien du reçu) avec journal d'envoi, relances des impayés, dépenses |
| Communication | Messagerie avec RBAC (enseignant ↔ parent, administration ↔ parent / élève), brouillons, messages envoyés **immuables**, masquage côté destinataire, historique en lecture seule et journalisé ; annonces immuables + correctifs ; réclamations ; notifications in-app / PWA |
| Traçabilité | Journal d'audit de toutes les créations / modifications (anciennes et nouvelles valeurs) / suppressions ; suppression contrôlée + suppression logique |
| BI | 1 Vue globale · 2 Finances (prévision des recettes) · 3 Pédagogie · 4 Absences (corrélation absentéisme / résultats) · 5 Enseignants · 6 Inscriptions & fidélisation (prévision N+1) · 7 Communication · 8 Ressources (occupation, conflits, équilibre) · 9 Early Warning System (scores de risque échec / abandon / impayés + alertes) · 10 Stratégie (prévisions, simulateur de scénarios, recommandations automatiques) |

## Architecture

```
client/   React 18 + Vite + Recharts (PWA)            → build statique servi par l'API
server/   Node.js / Express — API REST, JWT, bcrypt, RBAC, PDFKit
          schema.sql  (PostgreSQL, school_id + annee_scolaire sur les tables métier)
          seed.js     (données fictives : 4 écoles, 4 années d'historique)
test/     e2e-api.js  (106 vérifications fonctionnelles)
docs/     Word des identifiants de démonstration
```

Multi-tenancy : chaque ligne métier porte un `school_id` ; le jeton JWT fixe l'établissement de l'utilisateur et toutes les requêtes sont filtrées côté serveur. Les fichiers (pièces jointes, corrigés) sont stockés en base, ce qui rend l'application portable sur tout hébergeur sans stockage objet.

Au premier démarrage sur une base vide, le schéma et les données de démonstration sont créés automatiquement.

## Lancer en local

Prérequis : Node.js ≥ 18 et PostgreSQL.

```bash
npm install
npm run build          # construit le frontend
DATABASE_URL=postgres://user:pass@localhost:5432/scolaris npm start
```

Puis ouvrir http://localhost:3000. Réinitialiser les données : `npm run seed`. Tests : `npm test` (sur une base fraîchement initialisée).

## Déploiement (URL HTTPS publique)

- **Render (recommandé, gratuit)** : pousser le dépôt sur GitHub → Render « New + » → « Blueprint » → choisir le dépôt. `render.yaml` crée le service web (Docker) et la base PostgreSQL ; l'URL `https://scolaris-xxxx.onrender.com` est fournie.
- **Railway** : « Deploy from GitHub repo », ajouter un plugin PostgreSQL (variable `DATABASE_URL` automatique), définir `JWT_SECRET`.
- **Docker / VPS** : `docker compose up -d` (application + PostgreSQL), puis reverse proxy Nginx + Let's Encrypt.

Variables d'environnement : voir `.env.example`.

## Comptes de démonstration

Mot de passe : `Demo@2026`. Super administrateur : `superadmin@scolaris.demo`.
Par école (`chebbi`, `ibnkhaldoun`, `elamal`, `oliviers`) : `admin@`, `directeur@`, `enseignant@`, `comptable@`, `parent@`, `eleve@<école>.demo`.
Détail dans `docs/Scolaris-Identifiants-Demo.docx`. Toutes les données sont fictives.
