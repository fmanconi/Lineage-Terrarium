# DECISIONI — mod visivi (F3)

Cose che non ho corretto perché chiedono una scelta di prodotto, un cambio fuori dalla mia
area o una misura che qui non si può fare. Una riga ciascuna.

## Da misurare

- **Costo per frame dei mod accesi (rapporto n.2):** sulla scheda va lanciato `kiosk_bench.py` con i mod di default e poi con `lineage_mods_state_v1` tutto a `false`; qui non c'è la scheda, quindi non so quanto costino davvero.
- **Cosa resta ridisegnato a ogni frame** (perché cambia a ogni frame): le particelle di seasons-flair (fino a 120 × ≤5 rect, un oggetto `fill` ciascuna), le 84 formiche di formicarium (≤9 rect l'una), le barre di healthbars con più animali, le impronte di trails finché sfumano; se la misura dice che pesano, la via è sprite/oggetti riusati al posto di `Graphics`.
- **Il benchmark `?bench` non spegne i mod** (`automatedRun` in `main.ts:830`): la misura sulla scheda include i mod accesi di default, e i numeri di R5 (2026-10-30) sono precedenti ai mod.
- **Guadagno della mappa "activity" (eco-heatmap):** ora 0.1 a secondo per cella occupata, decadimento 0.005/s (prima 0.05 a frame, cioè 1.5/s a 30 fps e sempre al massimo); la scala giusta si giudica a occhio sul disegno, non l'ho potuta vedere.
- **Soglie di trails** (nuovo mondo = più del 25 % dei 576 punti campione cambia fra terra e mare; passo di guarigione 0.5 s): scelte a ragionamento, da vedere su un'apocalisse vera e su una crescita del mare.

## Scelte di prodotto

- **Salute, stamina e sete di healthbars sono numeri disegnati nel renderer, non del sim (n.6):** ho solo dichiarato nella descrizione che lo sono; togliere quelle barre (tenere solo la fame/energia) o farle arrivare dal sim è una scelta tua.
- **Grazing marks di trails (n.5):** `Subject` (`director.ts`) non ha `grazing`, quindi nella scena vera non compare mai un segno; per attivarlo bisogna portare il flag "sta mangiando" da `herd.subjects()` (`herd.ts`, `main.ts`, fuori area) e poi rimettere la frase nella descrizione. Il codice e il suo test restano; la descrizione non lo promette più.
- **Christmas nel launcher (n.9):** il manifest dice `default: false` perché un file non può dire "stagionale", quindi in dicembre il launcher mostra spento un mod che la scena accende da sola; per dirlo giusto serve un campo a tre stati (per esempio `"default": "seasonal"`) letto da `games.py` (`mods_state`) e da `launcher.html`. Il launcher scrive in `prefs.json` solo i mod che l'utente ha toccato nel launcher: se tocca Winter Holidays, la scelta è fissa e il calendario non conta più (voluto).
- **Christmas, caso limite:** se lo storage del browser è rifiutato (`browserStorage()` nullo) il mod legge uno storage in memoria diverso da quello del registro, quindi non vede la scelta fatta nel menu e il calendario la può sovrascrivere ogni ora; il registro in quel caso non la ricorda comunque dopo un riavvio.
- **Formicarium, anatomia dettagliata (n.16):** il disegno "macro" parte da 16 pixel per cella, cioè in tutta la vista locale anche senza zoom; ho corretto il commento e non il comportamento. Se volevi l'anatomia solo con Close Zoom va cambiata la soglia `MACRO_FROM_TILE` (e il disegno a 1× diventa quello da 2 pixel).
- **Impronte e formiche sotto lo zoom di xl-scale:** trails e formicarium usano `options.tile` (pixel dello schermo per cella, con lo zoom), mentre l'arte degli animali è ingrandita: a 4× un'impronta è un quarto di pixel d'arte accanto a un animale a pixel grandi. Healthbars invece usa `TILES[view]` apposta (barre ingrandite insieme agli animali: il n.14 del rapporto non è un difetto). Se vuoi impronte e formiche della stessa taglia dell'arte, serve passare `zoom` ai mod (cambio di `options` in `main.ts`).
- **Formicarium, formiche "returning":** vanno dritte al formicaio anche su un tratto di mare; le formiche in cerca e in allarme invece non entrano in mare. Fargli aggirare l'acqua chiede un percorso, non una correzione.
- **Vento di seasons-flair (n.13):** il sim non ha una direzione del vento; `main.ts` passa `windX = forza` e `windY = 0.2` fissi, quindi le particelle entrano sempre da sinistra. Dare una direzione vera è un cambio al sim/atmosfera, non l'ho toccato.

## Fuori dalla mia area (da fare da chi tocca quei file)

- **Rotella con la schermata d'aiuto aperta (n.20):** `main.ts:1085` controlla `modMenu.isOpen()` e `fieldGuide.open` ma non `help.isOpen()`; è una riga, ma `main.ts` non è mio.
- **Manifest (`builtin-manifest.json`, di F1):** ho cambiato solo le righe `description` di health-bars, footprints-trails, seasons-flair, eco-heatmap, formicarium e christmas-yule (il test `manifest.test.ts` le vuole uguali alle descrizioni dei mod); nessun `default` e nessun id toccati.
- **`docs/design/controls.md` e `renderer/tests/controls/registry.test.ts`:** toccati per il nuovo tasto `O` di Data Overlays e per le righe di aiuto (health bars, Close Zoom 1×–4×); il test dei controlli ora afferma che nessun tasto dei mod incorporati è condiviso.

## Ambiente

- **Node 20 qui non ha `navigator`** e `pixi.js` lo legge all'import: con `npx vitest run` normale falliscono 42 file di test (32 per `ReferenceError: navigator is not defined`) già prima delle mie modifiche. Per misurare ho usato una configurazione locale non versionata (`vitest.local.config.ts` + uno shim) che ho poi tolto; con Node ≥ 21 non serve.
