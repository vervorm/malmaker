# Malmaker – modulaire gipsmallen uit een STEP-vorm

Webapp (prototype) die vertrekt van een STEP-bestand van het positief en daaruit
modulaire gipsmaldelen met locks genereert. Je ziet live hoe de vorm verandert
als je herhaalstukken toevoegt (kubus → balk in de breedte of hoogte, cilinder
doormidden → stadionvorm).

## Openen

- **Snel:** dubbelklik `malmaker.html`. Alles zit in dat ene bestand (ook OpenCascade),
  er is geen server of internet nodig. Het laden duurt een paar seconden.
- **Ontwikkelen:** `npm install` en daarna `npm run dev` (Node 20+). Open de link die Vite toont.
  `npm run build:single` maakt een nieuwe `malmaker.html` in `dist-single/`.
  `npm test` draait de rekenkern zonder browser op de testkubus.

## Werkwijze in de app

1. **Vorm:** kies een STEP-bestand (STL als noodoptie). Bevat het bestand meerdere
   lichamen, kies er één.
   - Of vertrek van een **basisvorm** (kubus, cilinder met Ø onder en Ø boven): scherp van zichzelf, met instelbare maten.
     Met *Randen afronden* klik je een rand aan, of een vlak voor alle randen ervan; nog eens klikken maakt
     ze weer scherp. Elke straal staat als regel in de lijst en is daar aan te passen. Een stadion is een
     kubus met de vier staande randen op bijna de halve breedte. Snijvlakken en herhalingen blijven staan
     als je een maat of afronding wijzigt.
   - Of maak de vorm uit een **profiel**. *Vrij*: sleep de punten van het silhouet (dubbelklik = punt erbij of weg, zoals in
     Vase Studio). *SVG*: open een SVG en kies **Roteren** of **Extruderen**. Afronden, voet, snijvlakken en
     maldelen werken zoals bij de andere basisvormen.
2. **Vlakken** per as X / Y / Z (v2.11.0):
   - **+ Vlak** voegt een vlak toe in het midden; typ de positie of klik een punt op de vorm aan (⌖). ✕ verwijdert het.
   - **Eén vlak**: *extruderen* 25 mm × 2 voegt op dat vlak twee rechte stukken van 25 mm in.
   - **Twee of meer vlakken**: de *tussenruimte* × 2 zet het stuk tussen die vlakken twee keer achter elkaar (× 1 = zoals de vorm is).
   - Een vlak op de buitenkant snijdt de vorm niet en is enkel een naad; die schuift mee als de vorm langer wordt.
   - De naden door de voet voeg je toe met de knop in de kaart **Voet**.
3. **Mal:** wanddikte, vloerdikte, open of gesloten.
   - Open: de opening loopt als **gietrand** recht omhoog door (standaard 10 mm), zodat het gips
     boven een afgeronde bovenrand niet tot 0 mm uitloopt.
   - Gesloten: het deksel ligt **bovenop** de mal. De wanden stoppen gelijk met de bovenkant van de
     vorm; het deksel is een aparte laag uit **stroken** over de volle buitenmaat, gedeeld op de naden
     van de herhaalas en vastgezet met tand-en-groef op de wanden. Middenstroken zijn herhaalstukken. Het gietgat is een conische
     **gietkraag** op de vorm (deel van de holte), af te snijden na het gieten. De **gietstop** (los printdeel) heeft dezelfde kegel door het deksel, rondom 'Speling stop' kleiner, met een kraag bovenop. **Gietgat zo groot mogelijk** kiest de grootste Ø waarbij de gietstrook aan beide kanten nog 'Min. rand' gips houdt; een te grote Ø geeft een waarschuwing.
   - Locks: puzzelsleutels
   (afgeknotte kegel met lossing), M op het ene en F (met speling) op het andere stuk.
   - **Tand-en-groef op elke naad** (standaard): rechte tand met ronde kop en lossing, loodrecht op de
     buitenwand en open aan de buitenkant, zodat het maldeel in een open siliconen moedermal te gieten is.
     Lengte = wanddikte − afstand tot holte. Naden zonder buitenwand (vloer) krijgen de tand van onderen.
     Vervangt de ronde sleutels; die blijven beschikbaar als je tand-en-groef uitzet.
   - **Afschuining 45°** op de vier staande buitenhoeken (standaard 10 mm).
   - **Gietgat:** automatisch in het midden maar naast de naden, of zelf aanklikken.
4. **Stuklijst en export:** unieke maldelen met aantallen; zip met STL + STEP per uniek
   maldeel, `stuklijst.csv`, de variant als STEP en de gebruikte instellingen.

## Regels die de app toepast

- Holte = vorm; buitenkant = rechthoekig blok met wanddikte rondom en vloerdikte eronder.
- Het blok wordt gesneden op alle naden (X, Y en Z). Elk vak wordt een maldeel
  (`hoek`, `wand`, `vloer`, `plaat`), per laag (`onder`, `midden`, `boven`, `deksel`).
- Tussen lagen zit de tand altijd boven op het onderste stuk. Rondom wijst M tegen de wijzers
  van de klok in (van boven gezien), zodat gedraaide stukken identiek zijn. Tussen vloer- of
  dekselplaat en wand krijgt de plaat de tand.
- Sleutels komen op het punt van de naad dat het verst van de holte ligt (minstens
  *min. tot holte* + straal), 2 sleutels als de naad langer is dan 70 mm.
- Unieke stukken: zelfde naam, maten (draaiing rond Z mag), volume, oppervlak en aantal sleutels.

## Aannames en beperkingen (prototype)

- Buitenkant is een blok, geen offset van de vorm.
- De losrichting per maldeel wordt nog niet gecontroleerd op ondersnijdingen.
- Het gietgat komt in het midden van het meest centrale dekselvak.
- Spiegelbeelden kunnen als hetzelfde stuk geteld worden (zelfde maten en volume).
- Rekenen gebeurt in de browser zelf; een mal van ±80 stukken duurt 10 à 30 s.

## Bestanden

- `src/lib/geom.js` – rekenkern (analyse, verlengen, maldelen, locks, unieke stukken)
- `src/lib/basisvormen.js` – instelbare basisvormen met randafrondingen
- `src/lib/profiel.js` – vorm uit een profiel: omtrek op maat, as, hoeken, roteren/extruderen
- `src/lib/svg.js` – SVG-bestand naar omtrekken in mm
- `src/lib/ProfielEditor.svelte` – silhouet met sleeppunten
- `src/lib/viewer.js` – 3D-weergave (three.js)
- `src/App.svelte` – interface
- `voorbeelden/` – testvormen (afgeronde kubus, cilinder)
- `scripts/` – testscripts voor Node

## Instellingen bewaren

- Alles wordt automatisch onthouden in de browser. Malinstellingen (wand, vloer, tand, gietgat, …) gelden voor elke vorm; snijvlakken, herhalingen, naden en gietgatpositie worden per vorm bewaard (bestandsnaam + afmetingen). Open je dezelfde STEP opnieuw, dan staan ze terug.
- **Bewaar…** schrijft alles naar `<naam>.malmaker.json`; **Laad…** leest zo'n bestand terug, of de `instellingen.json` uit een export-zip.
- **standaard** (bij 3 · Mal) zet de malinstellingen terug; **opnieuw** (bij 2) wist alle snijvlakken van deze vorm.
- **Begin opnieuw** (bovenaan) maakt alles leeg: vorm, snijvlakken, voet, patronen en malinstellingen. De volgende vorm start zonder vlakken, ook als je daar vroeger snijvlakken voor had. **Haal terug** maakt dat ongedaan, tot je een nieuwe vorm kiest of de pagina herlaadt.
- Het geheugen hoort bij de browser én bij de plek van malmaker.html: verplaats je het bestand, dan begin je leeg (gebruik dan Bewaar/Laad).

## Snijvlak aanklikken

- Klik een vlak in de 3D-weergave (zolang de maldelen niet getoond worden): het lichtst op, de rest wordt gedimd, en de bijhorende regel in de zijbalk krijgt een kader. Nog eens klikken = uit. Omgekeerd: een regel in de zijbalk aanklikken licht het vlak op.

## Gietbaarheid en moedermallen

- Na het genereren krijgt elk uniek gipsdeel in de stuklijst een bolletje: groen = geen ondersnijding, oranje = licht (siliconen buigt), rood = zwaar. De app zoekt per deel de beste open zijde (gipsvlak) uit de 6 asrichtingen: het deel moet recht uit een open siliconen mal kunnen. Ondersnijdingen worden gemeten met een raster van kolommen (1 mm) en apart getoond voor de vorm zelf en voor tand/groef.
- Selecteer een deel: de ondersnijdingen kleuren rood in 3D.
- Export (optie Moedermallen): per uniek deel `moedermal/<deel>-master-op-bodem.stl` (master met het open gipsvlak tegen een bodemplaat, siliconen dikte rondom) en `moedermal/<deel>-kader.stl` (los kader dat rond de bodemplaat schuift, tot 'siliconen dikte' boven de master). De stuklijst krijgt open zijde, ondersnijding en siliconenvolume (ml).

## Masters en siliconen mallen bekijken

- Knop **Masters en siliconen mallen bekijken** (onder de stuklijst): alle unieke gipsdelen naast elkaar, per deel van voor naar achter: het gipsdeel zoals het gegoten wordt (open gipsvlak boven), de master (printdeel) op de bodemplaat met het kader, en de siliconen mal die eruit volgt (omgedraaid, holte boven). Met de vinkjes onderaan toon/verberg je gipsdeel, master, kader en siliconen; met het oogje per onderdeel in de stuklijst toon/verberg je een heel onderdeel (ook in de malweergave).
- De export gebruikt precies wat je hier ziet en voegt per deel ook `-siliconen-ter-controle.stl` toe.

## Gietbaar door constructie (11 dec, vervangt de vorige tand-en-groef)

- Elk gipsdeel heeft een vaste **losrichting** (open gipsvlak): wand- en hoekstukken de buitenkant (hoekstukken de Y-buitenkant), vloerdelen de onderkant, dekselstroken de bovenkant. Overige stukken: de richting met de minste ondersnijding.
- **Tand-en-groef** = tand met ronde kop (afgerond uiteinde aan de holtekant) en schuine flanken (breedte, hoogte, flankhoek), in de losrichting van de buren, open aan de buitenkant (open gipsvlak) en stoppend op 'afstand tot holte' van de vorm (standaard 12 mm): tand en groef komen nooit in de holte. De siliconen pelt los van tand en groef; de gietbaarheidscheck kijkt daarom alleen naar de vorm. Kruisen twee tanden in dezelfde cel, dan wijkt de latere voor de groef van de eerdere. Naden waar dit niet kan (open vlak op de naad, buren met een andere losrichting, te smal) krijgen geen tand en staan in het logboek. M/F-regel: de tand zit altijd rechts (van buiten bekeken, dus tegen de klok rond het midden) en naar boven; de groef volgt. Zo zijn alle hoeken en wanden van een laag hetzelfde blok, gedraaid (kubus gesloten: 15 → 11 unieke delen, MALMAKER open: 14 → 8). Hoeken: het open vlak draait mee rond het midden, en de stuklijst controleert met een echte vergelijking (draaien rond Z, 0/90/180/270°) dat blokken met dezelfde naam echt hetzelfde blok zijn.
- **Controle**: elk uniek deel wordt in zijn eigen losrichting nagekeken. Groen = gietbaar; rood = niet gietbaar, met hoeveel, hoe diep en een voorstel (bv. een naad rond Y = …). Rood in 3D = waar de siliconen het deel vasthoudt.
- **Mal in één richting gesneden** (v2.8.0): zijn er in X en/of Y geen naden (gesloten ringen, of een vaas doormidden), dan krijgt elke naad een tand per buitenzijde i.p.v. één per paar buren. Kaart Locks: *Tanden per naad* 1, 2 of 4 (standaard 4; 2 = tegenover elkaar op de verste zijden) en *Eén mogelijke stand* (standaard uit): één tand per laagnaad staat een tandbreedte uit het midden. Bij een mal die doormidden gesneden is, heeft elke helft de tanden van zijn eigen zijden en zit er op de staande naad links en rechts een tand. Mallen met naden in X én Y veranderen niet. Controle: `node scripts/test-ring.mjs`.
- **Bodem uit één deel** (v2.8.1): kaart Mal, standaard uit. Is er een naad in Z en in X of Y, dan blijft de onderste laag één stuk (`onder-bodem`) met tanden naar elk deel erboven. Typisch voor een vaas: doormidden over X of Y, plus een naad op het grondvlak.
- **Afschuining buitenhoeken** staat nu standaard op 0: een schuine hoek geeft een siliconen lip boven het hoekstuk.
- Het gietgat in het deksel is recht (geen kegel): een kegel is ofwel niet gietbaar ofwel krijg je de stop er niet in.
- De masters en siliconen mallen volgen de vaste losrichting.

## Drie stappen (12 dec)
De app werkt in drie stappen, bovenaan aan te klikken: **1 Vlakken** (vorm, snijvlakken, herhaling) → **2 Maldelen** (malinstellingen nakijken, dan op "Maldelen genereren" klikken; stuklijst, export) → **3 Moedermallen** (instellingen nakijken, dan "Masters en siliconen mallen berekenen"; export).

Herhalen per as:
- **Eén snijvlak**: raster en teller werken op dat vlak; er wordt een recht stuk van n × raster ingevoegd.
- **Twee of meer snijvlakken**: geen raster meer; tussen elk paar vlakken staat een teller en die *ruimte* wordt n keer gedupliceerd (ook als ze niet prismatisch is). Verschilt de doorsnede in beide vlakken meer dan 1%, dan waarschuwt de app (trede). Wisselen tussen beide modi zet de tellers op 0.

## Zones geschrapt (12 dec)
De rechte zones (zone kiezen, zoneband in 3D, uitlijning/naadverschuiving) zijn uit de app gehaald op vraag van Steven. Intern controleert de app nog of een snijvlak loodrecht door een rechte wand gaat (waarschuwing bij het vlak).

- Gesloten mal (12 dec): het dak (dekselstroken) draagt de tand, de bovenste wanden de groef.
- Gietgat (12 dec): keuze "midden van een strook" (standaard) of "midden van de mal". Valt het midden op een strooknaad, dan krijgt elke strook een half gat; de gietstop overspant beide.
- Gietgat = trechter (12 dec): "Diameter onderaan" (onderkant deksel) + "Hoek trechter"; gietstop volgt de trechter. "Zo groot mogelijk" geschrapt; de app toont de bovendiameter en waarschuwt als de strook zou breken. Let op: de trechter is een ondersnijding voor de gietstrook (open bovenkant).
- Losse trechterkern (Steven koos 12 dec): per gietstrook een geprinte kegel (trechter + greep boven + centreerpen onder). De master van de gietstrook heeft het gat gevuld + dezelfde pen (siliconen krijgt een gaatje om de kern te centreren). Na het uitharden trek je de kern naar boven uit het gips; de gietbaarheidscheck kijkt naar de gietstrook met gevuld gat.
- 12 dec: trechter en trechterkern teruggedraaid op vraag van Steven; enkel een recht gietgat.

## Moedermal: bodem + 2 kaderhelften
Per uniek gipsdeel 3 printdelen: `bodem-met-master` en 2× dezelfde `kaderhelft` (naad in het midden, helft B = helft A 180° gedraaid).
Tab 4 toont de lijst met maldelen; per deel "per mal" = aantal masters in één siliconen mal (raster, siliconen dikte ertussen). Parameters (tab 4): Siliconen dikte (10), Bodem (2), Wand kader (2), Flens (25), Ribben (1), Rib hoogte (1), Speling rib (0.2).
Afdichtribben: driehoek 45°, gelijk verdeeld over de flens (ring op de bodem, ribben/groeven op de naad). Groef = rib + speling loodrecht op de flanken. Rib hoogte wordt begrensd door bodem en wand.
Binnenmaat kader = master + 2× siliconen; buitenmaat = binnenmaat + 2× (wand + flens); kaderhoogte = master + siliconen.

## Extra vloer 4M
Bestaat de ondervloer enkel uit delen met 3M+1F (vloer gesneden door snijvlakken), dan voegt de app `onder-vloer-4M` toe: één vloerstuk met 4 tanden voor de mal zonder herhaling (binnenste naden weg, alleen de buitenste naden per as). Het staat niet in de 3D-mal maar wel in stuklijst, moedermallen en export.

## Siliconen
In tab 4 rekent de kolom ml live mee met "per mal" en de moedermal-instellingen (schatting uit de bounding box, gelijk aan de berekende waarde voor rechthoekige delen); onderaan het totaal.

## Online (GitHub Pages)
https://vervorm.github.io/malmaker/ wordt bij elke push naar main automatisch gebouwd (.github/workflows/pages.yml).
Eenmalig nodig: Settings → Pages → Source: "GitHub Actions".

## Patronen (wandvariaties)
Tab 2, Patronen (mag je overslaan):
- "+ patroon": laad een of meer hoogtekaarten (PNG/JPG, wit = hoog op de klei). Per patroon: naam, diepte, "passend" (beeld precies over het vlak) of herhalen met een breedte (mm).
- Klik een vlak aan op de vorm. Het vlak loopt tot aan de snijvlakken; het patroon staat er meteen op. B × H (mm) = het zichtbare patroonvlak op de klei; stem je PNG daarop af. Nog een vlak = nog eens klikken, per vlak een eigen patroon of blanco.
- Verplaats je een snijvlak, dan volgt het patroonvlak. Moedermallen zoekt bij elk vlak het juiste maldeel; een maldeel kan meer wanden met een patroon hebben (zie v2.15.0).
- Het beeld staat op de klei zoals je het tekent: boven = boven (vloer: boven = +Y), van buiten bekeken.
- De master krijgt op die wand een verhoging met achtersnede, de siliconen mal dus een uitsparing. Per aangeduide wand exporteert de app een plaat voor elk toegevoegd patroon (`<deel>-patroonplaat-<patroon>-x<n>.stl`) plus een vlakke `<deel>-patroonplaat-blanco-x<n>.stl` voor gladde wanden. Patroon "blanco" in de tabel = uitsparing met vlakke plaat.
- Instellingen: Plaatdikte, Rand, Speling plaat (rondom kleiner dan de uitsparing), Achtersnede.

## Herladen
Het laatste vormbestand wordt in de browser bewaard (IndexedDB). Bij herladen leest de app het opnieuw in en genereert de maldelen opnieuw als die er waren; je komt terug in dezelfde stap. Patronen (PNG's) moet je opnieuw laden.

## Siliconenhoogte en maten (v1.5.0)
- De verhoging voor de patroonplaat telt mee in de hoogte: kader en siliconen gaan zo hoog dat er overal 'Siliconen dikte' boven het hoogste punt van de master zit (ook in de ml-schatting).
- Tab 4 toont maatlijnen (toggle "maten"): gipsdeel B/D/H, kader buiten/binnen/hoogte, siliconenblok B/D/H + siliconen dikte, patroonplaat B/D/dikte.

## In de Claude app
De gewone build (`npm run build`, map `dist/`) staat ook als artifact in de Claude app. Downloads lopen daar via de downloads-capability van het artifact (bevestiging per bestand); buiten Claude gewoon via de browser.

## Horizontale tand aan de vloer (v1.7.0)
Staande naden aan een vloerdeel (vloer-wand, vloer-hoek, vloer-vloer) krijgen een HORIZONTALE tand langs de naad in plaats van een verticale: de vloer kan zo niet meer naar onder uit de mal vallen. De siliconen rekt bij het lossen over tand of groef (Steven: zoals bij elke F). Breedte = min(tandbreedte, vloer − afstand tot holte − 4), tussen 2 mm boven de onderkant en 'Afstand tot holte' onder de vorm; ronde koppen aan beide einden, vrij van de hoeken. M/F volgt de bestaande regels (vloer tegen wand: vloer M). Een draaglip (v1.6.0) is teruggedraaid.
- v1.8.0: de vloertand heeft eigen instellingen (Locks → Vloertand: breedte, hoogte, hoek flank) en kan "Kort" (ronde koppen, vrij van de hoeken) of over de "Volle lengte" van de naad (recht profiel, open aan beide einden). Breedte wordt nog altijd begrensd door vloerdikte − afstand tot holte − 3.
- v1.9.0: doorsnede in de 3D-weergave (balk onderaan: sectie – / X / Y / Z, schuif voor de positie, ⇄ andere helft); snedes worden effen donkerder gevuld. (Afronding van tanden in v1.10.0 weer weggehaald: te complex.) v1.10.0: snedes gearceerd (schuine lijnen).
- v1.11.0: knop "iso" (orthografisch, isometrische kijkrichting) naast "perspectief"; toggle "maten": stap 1 B/D/H van de vorm, stap 2 kettingmaten per naad in X/Y/Z plus buitenmaat van de mal.
- v1.12.0: navigatiekubus rechtsboven (Voor/Achter/Links/Rechts/Boven/Onder, assen X/Y/Z): draait mee met de weergave; klik op een vlak, rand of hoek = kijken vanuit die richting (werkt ook in iso).

## v2.0.1
L-hoek (v2.1.0) teruggedraaid op vraag van Steven: te complex. Functioneel gelijk aan v2.0.0.

## v2.0.2
Doorsnede: omtreklijn rond elk snijvlak, arcering in de kleur van het blok op witte ondergrond.

## v2.0.3
Snede gevuld via stencil: binnenvlakken (tand/groef) schijnen niet meer door de arcering.

## v2.0.4
Stap 2: **Alle blokken op printplaat (STL)**. Elk exemplaar van elk blok, rechtop zoals in de mal, verdeeld over printplaten
van "Plaat (mm)" (standaard 420 × 420), 5 mm tussenruimte. Zip met één STL per plaat + printplaten.txt (welke blokken waar).
De extra 4M-vloer zit er niet in (enkel de samengestelde mal).

## v2.0.5
Printplaat downloadt rechtstreeks als STL (geen zip); bij meerdere platen één STL per plaat.

## v2.0.6
Printplaat: blokken niet meer 90° gedraaid (zelfde X/Y-richting als in de mal), 10 mm tussenruimte, compact en in het midden van de plaat.

## v2.0.7
Stap 1: **Testvorm**-knoppen (Kubus 100, Balk 200×80, Cilinder Ø100, Stadion 160×80, Beker conisch), alle randen R5,
in de app gemaakt (geen STEP-bestand nodig). Ze laden zoals een STEP-bestand (ook herladen werkt).

## v2.0.8
Stap 2: waarschuwing per laag zonder horizontale locks (of met delen zonder horizontale lock). Het deksel telt niet mee.

## v2.0.9
Waarschuwing "geen horizontale locks" prominent: rode balk onder de genereerknop en bovenaan in het 3D-beeld.

## v2.0.10
Stap 1: kaart **Variaties**. Raster X × Y (+0..+3) met de buitenmaat van de vorm, Z als rij erboven. Eén klik zet de
herhalingen: alle herhaalbare elementen van die as (elk vlak bij 1 vlak, elke ruimte bij 2+ vlakken) krijgen hetzelfde aantal.

## v2.3.0
Tab 4: keuze **Siliconen / Printmal**. Printmal = gips rechtstreeks in een geprinte mal, opgebouwd zoals het siliconenkader:
- **bodem**: vlakke plaat met de kern/holtevorm, driehoekrib rondom;
- **kader** met onderflens en staande naadflenzen (klemranden, rib/groef). Zonder tanden opzij: 2 gelijke L-helften met de
  naad over de diagonaal. Met tanden opzij: 4 wanden, elk los loodrecht op zijn zijde;
De open zijde wordt voor de printmal per deel gekozen: geen ondersnijding (niets rekt) en geen tand of groef in het open gipsvlak (zie v2.10.0).
Niet losbare delen krijgen een rode melding.
Volgorde lossen: bodem eraf, kader opzij.
Export `printmal/<deel>-bodem|kaderhelft-x2|wand±X/±Y.stl`, in printstand.
Controle: `node scripts/nt/printmal-check.mjs` (botsing bij lossen, overlap en lek = 0).
(v2.2.0 was een eerste versie zonder klemranden, niet printbaar.)

## v2.3.1
Tab 4, printmal: de mal staat standaard gesloten in beeld; schuif **uiteen** toont hoe de delen lossen (wanden opzij).
Controle dat de delen aansluiten: `node scripts/nt/printmal-dicht.mjs` (precies 2 holtes: gietholte en kern-/buitenlucht, geen doorgang).

## v2.4.0
Stap 1: kaart **Voet** (Geen / Ring): hoogte, breedte onderaan, afstand tot rand, hoek flank. Code: `src/lib/voet.js`.
- De ring komt op de variant, na het herhalen: altijd één doorlopende voet rond de hele vorm, nooit mee gedupliceerd.
- (sinds v2.7.2 niet meer vanzelf, zie daar) Aan elke zijde (X en Y) komt een naad door het standvlak van de voet (binnenkant in de vloer, buitenkant in de wand);
  anders zit de holte binnen de ring als ondersnijding in de wandstukken. Ligt er al een eigen naad in het standvlak, dan geldt die.
- Zit er al een rechte ring onder een STEP (zoals cube-v3), dan neemt de app die over als voet met zijn maten. Andere voeten
  (afgerond, blokjes, ...) blijven gewoon deel van de vorm.
- Snippers < 1 cm³ in een binnenvak gaan vast aan het wandstuk ernaast.
- Test: `node scripts/test-voet.mjs [bestand.step]`, in de browser `scripts/e2e/voet.mjs`.

## v2.5.0
Stap 1: **basisvormen** in plaats van testvormen. Kubus en cilinder (Ø onder en Ø boven, dus ook conisch), scherp en met
instelbare maten; randen of vlakken aanklikken om af te ronden.

## v2.5.1
Kaart **Voet**: toggle **Naden door voet** (Aan / Uit, standaard Aan). Uit = geen verplichte X/Y-naden door het standvlak, zodat een
cilinder met voet uit gesloten ringen kan bestaan (printmal). Wordt mee bewaard met de instellingen.

(Vervangen in v2.7.2.)

## v2.6.0
Printmal: aantal **Ribben** instelbaar (bodem, onderflens en naadflenzen). De staande rib op de naadflens is nu een driehoek van 45°
zoals op de bodem; in v2.3.0 t/m v2.5.1 stond daar per vergissing een rechthoek.

## v2.7.2
- Stap 1: knop **Begin opnieuw** / **Haal terug**. De app plaatst zelf geen snijvlakken meer.
- Schakelaar **Naden door voet** is weg en de app legt die naden niet meer vanzelf. Met een voet staat in de keuzelijst bij X en Y
  **naden door de voet**; ze schuiven mee met herhalingen en maten. Bewaard per as als `voet: true` in `assen`; het oude `voet.naden` telt niet meer mee.
- **Gietrand boven de vorm** staat standaard op 0 mm (was 10); een bewaarde 10 wordt eenmalig 0. **Begin opnieuw** en het laden van een STEP zetten ze altijd terug op 0 (v2.7.3).

## v2.9.0
Stap 1: basisvorm **Profiel**.
- **Vrij**: silhouet met sleeppunten (monotone spline, overgenomen uit Vase Studio). Ø is altijd de breedste plaats.
- **SVG**: paden, vormen, groepen en transformaties; maat uit `width`/`height`/`viewBox` (zonder eenheid: 96 dpi, Illustrator 72 dpi).
  Losse lijnen met gelijke uiteinden worden één omtrek. Staan er meer omtrekken in, dan kies je er één; een bladkader komt achteraan.
- **Roteren** rond een as links, midden of rechts van de tekening. Een open lijn wordt naar de as toe gesloten. *Afstand tot as* is
  voor een tekening van enkel de wand. **Extruderen** gaat langs Z; een gat in de omtrek telt niet mee.
- Scherpe hoeken (knik groter dan 12°) zijn aan te klikken en af te ronden. Een voet die in het profiel getekend is, blijft deel van de vorm.
- Voorbeelden: `voorbeelden/profiel-schaal.svg`, `voorbeelden/profiel-omtrek.svg`. Test: `node scripts/test-profiel.mjs`, in de browser `scripts/e2e/profiel.mjs`.

## v2.9.1
Voet onder een afgeronde onderkant van een gebogen profiel gaf "de voet past niet op de onderkant": opgelost.

## v2.10.0
Printmal: het losse stuk ("brug") op het open gipsvlak is weg. Het open gipsvlak is nu altijd een zijde zonder tanden of groeven,
want dat vlak wordt afgestreken en is anders een aansluitvlak.
- Heeft een deel boven én onder een slot (gesloten middenring, dunne hoek met afschuining), dan wordt het op een buitenkant gegoten.
  De kern of de wig van de afschuining zit dan vast aan de zijwand waar hij recht mee weg kan.
- Een wand met een liggende kern komt in de export op zijn rug te liggen, met de kern recht omhoog.
- Kan een kern nergens recht weg (ring die in het midden het breedst is), dan blijft de melding *niet losbaar*.
- Controle: `node scripts/nt/printmal-check.mjs`, of met een eigen instellingenbestand `BESTAND=pad.malmaker.json node scripts/nt/printmal-check.mjs`.

## v2.11.0: vlakken vereenvoudigd

Voorstellenlijst, 3 punten, Vlak aanklikken, Raster en Extra naden zijn weg uit stap 1. Zie *Vlakken* bovenaan. Oude
instellingenbestanden blijven werken: het raster wordt de extrusie-afstand, extra naden door de vorm worden gewone vlakken.
Controle: `scripts/e2e/vlakken.mjs`.

## v2.12.0: patronen op gebogen wanden
- Patronen kunnen ook op gebogen wanden (cilinder, kegel, vaas, profiel). Vlakken die vloeiend boven of naast elkaar aansluiten, horen samen bij de wand; een afronding onder 15 mm niet. B is de lengte langs de bocht (op het breedste punt), H langs het profiel.
- Siliconen: losse gebogen plaat in een uitsparing, met achtersnede aan onder- en bovenrand. De plaat staat in de export rechtop.
- Printmal: patroon (ook op vlakke wanden) op de kern van de bodem, zonder rand. Per patroon een eigen bodem `printmal/<deel>-bodem-<patroon>.stl`, naast de gladde `<deel>-bodem-blanco.stl`; in beeld staan de bodems die niet in de mal zitten eronder. Bodem en reliëf zijn twee overlappende lichamen in één STL; de slicer voegt ze samen.
- Het reliëf staat haaks op de wand. "uitlopend" per patroon: volle diepte tot 45° van het midden, daarna afnemend tot nul op 80° (vlak bij de naad); flanken die zouden haken worden schuiner. Uit = overal even diep, dat haakt aan de naad. Printmal: altijd uitlopend.
- Herhalen op een gebogen wand (en in de printmal): de breedte wordt afgerond op een heel aantal per maldeel, zodat het patroon op de naad aansluit.
- Geen patroon: gesloten ring (eerst over X of Y snijden), bocht krapper dan de plaatdikte, of printmal waarvan de holtevorm aan een zijwand zit.
- Code: `src/lib/gebogen.js`. Controle: `node scripts/test-gebogen.mjs` en `scripts/e2e/gebogen.mjs`.

## v2.13.0: tab Patronen
- Vier tabs: Vlakken, Patronen, Maldelen, Moedermallen. De kaart Patronen en "Wand aanduiden" zijn weg uit Moedermallen; Plaatdikte, Rand, Speling plaat en Achtersnede staan nu in de tab Patronen.
- Code: `vormVlak` en `vormRelief` in `src/lib/gebogen.js`. Controle: `scripts/e2e/patronen.mjs`.

## v2.14.0: maldelen samenvoegen

Tab Maldelen, kaart **Samenvoegen** (Aan): klik twee of meer buren aan in 3D en kies *Voeg samen*; *Splits* maakt een
samengevoegd blok weer los. Ook vloerdelen, L-vormen en delen van twee lagen; niet het deksel en niet een bodem uit één deel.
Open gipsvlak van het blok: de buitenkant met de minste ondersnijding, de onderkant enkel als het opzij niet lukt. Per paar
buren één tand. Samenvoegingen horen bij de vorm (ook in het instellingenbestand) en gelden voor elke herhaling van die delen.
Een vlak verschuiven mag; komt er een vlak bij of valt er een weg, dan vervallen enkel de samenvoegingen waarvan een deel verandert.
Controle: `scripts/test-samen.mjs` en `scripts/e2e/samen.mjs`.

## v2.15.0: meer dan één patroon per maldeel
- Elke wand van een maldeel kan een eigen patroon (of blanco) krijgen: klik gewoon meer vlakken aan. Ook de zijwand en de vloer van een hoekdeel, die evenwijdig staan met de losrichting. Het reliëf blijft daar recht en overal even diep, dus het haakt (keuze van Steven: recht lossen, scherp reliëf).
- Siliconen: per wand een eigen uitsparing en platen, `<deel>-patroonplaat-vlak<n>-<patroon>-x<n>.stl`; met één wand blijft de naam zonder `vlak<n>`. Aan een scherpe hoek tussen twee wanden met patroon wordt de rand aan die kant een plaatdikte breder (3 wordt 6 mm), anders raken de uitsparingen elkaar. B × H in de tab Patronen houdt daar rekening mee.
- Hoekdelen die hetzelfde blok zijn, krijgen overal dezelfde patronen, ook als je de vlakken op verschillende hoeken aanklikt.
- Twee wanden recht tegenover elkaar op één deel (halve kubus) gaat niet: melding.
- Printmal: één patroon per deel, op de wand die met de bodem loskomt. De andere vlakken krijgen een melding.
- Code: `hoekRanden` in `src/lib/gebogen.js`, `patterns` in `motherMold`. Controle: `node scripts/test-meer.mjs` en `scripts/e2e/meer.mjs`.
