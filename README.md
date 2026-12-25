# Trein of auto

Vergelijkt een rit in Nederland van deur tot deur: trein en ander ov, de auto en P+R. Je ziet kosten, reistijd en CO₂ naast elkaar, en één advies.

Een klein project voor eigen gebruik, zonder advertenties en zonder winstoogmerk.

## Starten

De app heeft geen installatie of bouwstap nodig:

```
python3 -m http.server 4330
```

Open daarna http://localhost:4330. Tests (Node 20 of nieuwer): `npm test`.

## Bestanden

- `index.html`: scherm en ophalen van gegevens
- `rekenen.js`: treinprijs, kortingen, autokosten, CO₂ en advies
- `parkeren.js`: straattarieven en garages
- `penr.js`: P+R-terreinen en hun voorwaarden
- `brandstofprijzen/`: grafiek met de prijs van benzine, diesel en LPG sinds 2006
- `beheer/` en `teller/`: bezoekcijfers en accounts, op AWS (Lambda, DynamoDB en Cognito). Niet nodig om de app te gebruiken. Proef met voorbeeldcijfers: `node teller/lokaal.mjs`
- `plekken.js`: lijst met garages en P+R's, gemaakt door `plekken-maken.py`

## Goed om te weten

- De treinprijs is een schatting op basis van de NS-tarieftabel. Actuele files zitten er niet in.
- Garage- en P+R-prijzen zijn een momentopname; de peildatum staat in de app.
- Instellingen en recente ritten blijven in je eigen browser. Een zoekopdracht gaat naar de diensten hieronder.
- De teller gebruikt geen cookies voor bezoekers en legt geen adressen of ritten vast.

## Bronnen

- Reisadvies: [Transitous](https://transitous.org/sources/). Alleen voor niet-commerciële, open projecten; lees hun [voorwaarden](https://transitous.org/api/) voordat je deze code zelf gebruikt.
- Autoroutes: [OSRM](https://project-osrm.org/), via de openbare servers van FOSSGIS en het OSRM-project
- Adressen: [PDOK](https://www.pdok.nl/)
- Parkeerplekken en straattarieven: [RDW open data](https://opendata.rdw.nl/)
- OV-fietslocaties: NS, via [OVapi](https://gbfs.openov.nl/ovfiets/gbfs.json)
- Benzineprijs: [CBS, pompprijzen per dag](https://opendata.cbs.nl/#/CBS/nl/dataset/80416ned/table) (CC BY 4.0), wekelijks bijgewerkt
- Kaartgegevens: © [OpenStreetMap](https://www.openstreetmap.org/copyright)

## Contact

Vraag, fout of idee? Maak een [issue](https://github.com/renzowesterbeek/trein-of-auto/issues) aan.

## Licentie

[MIT](LICENSE). De gegevens van de bronnen hierboven vallen onder hun eigen voorwaarden.
