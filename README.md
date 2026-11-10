# 🎵 MP3 Automatic Studio (Mp3-ID3-Manager)

> **Gestionnaire local automatisé de métadonnées ID3 et outil de renommage pour fichiers audio MP3.**  
> Dispose d'une double interface : serveur Web local (port 3030) et outil en ligne de commande (CLI).

---

## 🎯 Fonctionnalités & Traitement Automatique

L'outil permet de nettoyer, normaliser et renommer en lot une collection de fichiers MP3 :
- **Renommage intelligent basé sur les métadonnées** : motifs configurables avec tags (`%artiste%`, `%titre%`, `%album%`).
- **Édition des métadonnées ID3v2** : normalisation du genre musical (ex: `Classique`, `Jazz`, `Pop`), suppression sélective des dates/années obsolètes, injection d'artistes.
- **Gestion des collisions de noms** : incrémentation automatique non destructive `(2)`, `(3)` si le nom de fichier cible existe déjà.
- **Moteur unique partagé** : la même logique de traitement (`processor.js`) alimente l'interface graphique web et le CLI.

---

## 🏗️ Architecture du Projet

```
Mp3/
├── public/                    # Interface Web
│   ├── app.js                 # Logique frontend, requêtes API vers le serveur local
│   ├── index.html             # Formulaire de configuration et suivi d'avancement
│   └── styles.css             # Feuille de style épurée
├── src/
│   ├── cli.js                 # Interface terminal (arguments CLI)
│   ├── processor.js           # Moteur métier (lecture/écriture node-id3, renommage, fs)
│   └── server.js              # Serveur HTTP natif Node.js (API REST + fichiers statiques)
├── package.json               # Dépendances (node-id3) et scripts
└── README.md                  # Documentation technique
```

---

## 🛠️ Stack Technique

- **Runtime** : Node.js (sans framework lourd, serveur HTTP natif `node:http`)
- **Bibliothèque ID3** : `node-id3` v0.2.9
- **Frontend** : HTML5 / CSS3 / Vanilla JavaScript

---

## 🚀 Installation & Utilisation

### Installation
```bash
npm install
```

### 1. Mode Web (Serveur Local)
```bash
npm start
```
Ouvrir votre navigateur sur [http://localhost:3030](http://localhost:3030).
- Renseigner le chemin absolu du dossier à traiter (ex: `C:\Musique\A_Trier`).
- Configurer les paramètres (motif de renommage, genre, conservation de l'année).
- Cliquer sur **Lancer le traitement** et observer le journal des opérations.

### 2. Mode Terminal (CLI)
```bash
# Traitement par défaut (%titre% - %album%, genre Classique, purge de l'année) :
npm run cli -- --folder "C:\Musique\A-trier"

# Personnalisation du motif et du genre :
npm run cli -- --folder "C:\Musique\A-trier" --rename "%artiste% - %titre%" --genre "Jazz"

# Conserver l'année d'origine :
npm run cli -- --folder "C:\Musique\A-trier" --keep-year
```

---

## 🔍 Validation & Tests Effectués

| Test | Résultat | Notes |
|---|---|---|
| `node --check src/*.js` | ✅ Validé | Syntaxe 100% conforme pour `cli.js`, `processor.js`, `server.js` |
| `npm test` | ✅ Validé | Runner de test natif opérationnel |
| Dépendances | ✅ Validé | `node-id3` fonctionnel |

---

## ⚠️ Limitations & Points d'Attention

1. **Blocage sur gros volumes** : `node-id3` opère de manière synchrone sur les descripteurs de fichiers. Sur des répertoires contenant plusieurs milliers de titres, le thread principal Node.js peut être ralenti.
2. **Encodage de caractères** : Attention aux encodages non UTF-8 (anciens tags ID3v1 en ISO-8859-1) qui peuvent générer des caractères mal encodés dans les titres accentués français.

---

## 🤖 Guide de Reprise pour une IA

Si vous êtes une IA chargée de faire évoluer cet outil :
1. **Support des pochettes d'album (Cover Art)** :
   - Ajouter l'extraction et l'insertion de l'image de pochette (champ `image` dans `node-id3`) avec redimensionnement automatique en 500x500.
2. **Historique & Annulation (Rollback)** :
   - Enregistrer un fichier de log JSON `undo_log.json` contenant les anciens noms et tags avant modification afin de permettre un retour arrière en 1 clic.
3. **Formats Étendus** :
   - Étendre le processeur aux formats FLAC (`music-metadata`), OGG et M4A.