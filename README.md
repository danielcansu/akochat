# AkoChat

En Discord-bot som lyssnar på en röstkanal och visar vad var och en säger, live, med rätt namn.
Texten visas i ett genomskinligt fönster ovanpå WoW och i terminalen.

## Innan ni börjar

Ljudet från alla i röstkanalen skickas till företaget Soniox, som gör om det till text.
**Berätta det för alla i samtalet först.** Boten skriver det också i Discord när textningen startar.
Soniox [uppger](https://docs.soniox.com/security-and-privacy.mdx) att de inte tränar på ljudet och inte
sparar det om man inte själv använder en tjänst som lagrar.

## Installera

1. Ladda ner `AkoChat-Setup.exe` från [senaste versionen](https://github.com/danielcansu/akochat/releases/latest) och kör den.
   Windows varnar för en okänd utgivare, eftersom appen inte är signerad. Välj *Mer info* och *Kör ändå*.
2. Fyll i två nycklar i fönstret som öppnas. De sparas krypterade på datorn.
   - **Discord bot-token:** gå till [Discord Developer Portal](https://discord.com/developers/applications), välj
     *New Application*, sedan *Bot* och *Reset Token*. Inga "Privileged Gateway Intents" behövs.
   - **Soniox API-nyckel:** skapa ett konto på [console.soniox.com](https://console.soniox.com), fyll på saldot och
     välj *Get API key*. [Priset](https://soniox.com/pricing) är cirka 0,12 dollar per timme och öppen ljudström.
     Varje person som pratar får en egen ström, som stängs efter 20 sekunders tystnad.
3. Tryck på *Bjud in boten till en server* och välj er server.
4. Gå in i en röstkanal och skriv `/textning start` i Discord. Avsluta med `/textning stopp`.

Blir ett ord fel? Lås upp fönstret, klicka på ordet, eller dra eller Ctrl+klicka för att ta med flera ord, och skriv
det rätta. Då byts det ut från och med nu, även i det som redan står i fönstret. Ta bort bocken vid *Byt alltid ut* om
det bara ska rättas den här gången. Ord som låter likadant rättas av sig själva: finns "Ako" i listan blir även "Acko"
och "Akko" rätt. Listan går att ändra i inställningarna, där `Karazhan = kan han` betyder "byt alltid ut".

Kör AkoChat på en dator åt gången med samma bot, annars svarar båda på kommandona. Boten textar ett samtal i taget.

Under *Vilka ska textas?* i inställningarna går det att stänga av personer. Deras ljud skickas då inte till Soniox och
kostar inget. Varje ny ström kostar lite, eftersom ordlistan skickas med, så håll den egna ordlistan kort.

## Fönstret ovanpå WoW

Appen ska köras på datorn där texten ska läsas.
Ställ in WoW på *Windowed* eller *Fullscreen (Windowed)*, annars kan spelet lägga sig ovanpå fönstret.

| Gör så här | Vad som händer |
|---|---|
| Dra i den övre listen | Flyttar fönstret |
| Dra i hörnet nere till höger | Ändrar storleken |
| *Inställningar* | Textstorlek, bakgrund, ordlista och nycklar |
| Rulla uppåt | Läs ikapp. "Till senaste" hoppar ner igen |
| Klicka på ett namn | Byter färg på personen. Färgen sparas |
| `Ctrl+Shift+F8` | Låser eller låser upp. När fönstret är låst går musen rakt igenom till spelet |
| `Ctrl+Shift+F9` | Döljer eller visar fönstret |

Namnet på den som pratar tänds längst ner innan texten har kommit. När fönstret är låst och det har varit tyst i
20 sekunder tonas det bort, och det kommer tillbaka när någon pratar. Det går att stänga av i inställningarna.

Lås, Dölj, Inställningar och Avsluta finns även i den blå ikonen vid klockan. Inställningarna sparas till nästa gång.

Repliker där någon säger *Ako* lyser gult och kanten blinkar till. Namnen ändras i inställningarna, och stavningar som
låter likadant räknas också.

## Om något slutar fungera

AkoChat ansluter igen av sig själv om kontakten med Discord eller Soniox bryts, och fortsätter texta samma samtal om
boten startas om. Under tiden syns en röd ruta som säger vad som är fel. Hjälper det inte, tryck på *Kopiera felrapport*
i rutan, i inställningarna eller i ikonen vid klockan, och klistra in den till den som hjälper dig.

Rapporten bygger på `%APPDATA%\AkoChat\log.txt`. Den innehåller tekniska händelser och röstkanalens namn, men inte
nycklarna eller det som sägs.

## Utveckla

Du behöver [Node.js](https://nodejs.org) 22.12 eller senare. Lägg `DISCORD_TOKEN` och `SONIOX_API_KEY` i `.env`
(se `.env.example`) eller fyll i dem i appen.

```
npm install
npm start
```

`npm test` kör testerna. De använder en låtsad taltjänst och egna ljudpaket, inte riktiga Discord.
Med `DEBUG=1` i `.env` syns tekniska detaljer i terminalen. När textningen stoppas skrivs det ut hur många
ljudpaket som gick att läsa. Många oläsbara betyder att Discords kryptering ställer till det.

| Fil | Uppgift |
|---|---|
| `app/main.cjs` | Startar appen, inställningarna och boten |
| `app/overlay-window.cjs` | Fönstret ovanpå spelet |
| `app/report.cjs` | Loggfilen och felrapporten |
| `app/people.cjs` | Sparar vilka som inte ska textas |
| `app/keys.cjs` | Sparar nycklarna krypterat och ordlistan |
| `app/words.cjs` | Läser ordlistan och lägger till rättningar |
| `src/main.ts` | Boten: inloggning, kommandon och röstanslutning |
| `src/listener.ts` | En ljudström per person från Discord |
| `src/watchdog.ts` | Avgör när röstanslutningen har fastnat och måste göras om |
| `src/dave.ts` | Går runt kända fel i hur biblioteket läser krypterat ljud |
| `src/vocabulary.ts` | WoW-ord och namn som hjälper taligenkänningen |
| `src/speaker.ts` | Delar upp en persons ljud i repliker (`Caption`) |
| `src/engine.ts`, `src/soniox.ts` | Gränssnittet mot en taltjänst, och Soniox |

### Ge ut en ny version

Höj `version` i `package.json`, checka in och pusha en tagg med samma nummer, till exempel `v0.2.0`.
GitHub bygger då installationsfilen och lägger upp den under *Releases*.
