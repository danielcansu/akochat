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
     Varje person som pratar får en egen ström, som stängs efter en minuts tystnad.
3. Tryck på *Bjud in boten till en server* och välj er server.
4. Gå in i en röstkanal och skriv `/textning start` i Discord. Avsluta med `/textning stopp`.

Blir ett ord fel? Lås upp fönstret, klicka på ordet, eller dra eller Ctrl+klicka för att ta med flera ord, och skriv det rätta. Då hamnar det i ordlistan, som hjälper
taligenkänningen nästa gång. Kryssa i *Byt alltid ut* om appen alltid ska byta det felhörda ordet mot det rätta.
Gör det bara med ord som annars aldrig används, till exempel "Acko" för "Ako". Listan går också att ändra under
*Egna ord och namn* i inställningarna. Skriv `Ako = Acko, Akko` där för att alltid byta ut.

Kör AkoChat på en dator åt gången med samma bot, annars svarar båda på kommandona. Boten textar ett samtal i taget.

## Fönstret ovanpå WoW

Appen ska köras på datorn där texten ska läsas.
Ställ in WoW på *Windowed* eller *Fullscreen (Windowed)*, annars kan spelet lägga sig ovanpå fönstret.

| Gör så här | Vad som händer |
|---|---|
| Dra i den övre listen | Flyttar fönstret |
| Dra i hörnet nere till höger | Ändrar storleken |
| A− och A+ | Mindre eller större text |
| ◐− och ◐+ | Ljusare eller mörkare bakgrund |
| Rulla uppåt | Läs ikapp. "Till senaste" hoppar ner igen |
| Klicka på ett namn | Byter färg på personen. Färgen sparas |
| `Ctrl+Shift+F8` | Låser eller låser upp. När fönstret är låst går musen rakt igenom till spelet |
| `Ctrl+Shift+F9` | Döljer eller visar fönstret |

Namnet på den som pratar tänds längst ner innan texten har kommit. När fönstret är låst och det har varit tyst i
20 sekunder tonas det bort, och det kommer tillbaka när någon pratar. Det går att stänga av i ikonens meny.

Lås, Dölj, Inställningar och Avsluta finns även i den blå ikonen vid klockan. Inställningarna sparas till nästa gång.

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
| `app/keys.cjs` | Sparar nycklarna krypterat och ordlistan |
| `app/words.cjs` | Läser ordlistan och lägger till rättningar |
| `src/main.ts` | Boten: inloggning, kommandon och röstanslutning |
| `src/listener.ts` | En ljudström per person från Discord |
| `src/dave.ts` | Går runt kända fel i hur biblioteket läser krypterat ljud |
| `src/vocabulary.ts` | WoW-ord och namn som hjälper taligenkänningen |
| `src/speaker.ts` | Delar upp en persons ljud i repliker (`Caption`) |
| `src/engine.ts`, `src/soniox.ts` | Gränssnittet mot en taltjänst, och Soniox |

### Ge ut en ny version

Höj `version` i `package.json`, checka in och pusha en tagg med samma nummer, till exempel `v0.2.0`.
GitHub bygger då installationsfilen och lägger upp den under *Releases*.
