const recommendedAddons = [
  '   - [Tártaro](https://www.curseforge.com/wow/addons/tartaro)',
  '   - [Overlord Forever](https://www.curseforge.com/wow/addons/overlord-forever)',
].join('\n');

const informationChannel = '`#📋│información-de-la-guild`';

export const guildRules = {
  es: [
    '1. **Tratemos a todos con respeto.** Las bromas están bien mientras todos estén cómodos. Evitá los insultos, el acoso y la discriminación en Discord, dentro del juego y en cualquier otro canal de comunicación.',
    '2. **Si hay un problema, hablalo con calma.** Si no se resuelve, avisale por privado a un oficial. Evitá llevar la discusión al chat general o interrumpir una actividad.',
    '3. **Usá cada canal para lo que corresponde.** Evitá el spam y las menciones innecesarias. Durante mazmorras, raids y eventos, dejá que se escuchen las indicaciones por voz.',
    '4. **El uso de Discord es obligatorio.** Cuando estés jugando con la hermandad, conectate a un canal de voz, aunque todavía estés solo. Si no podés hablar, podés quedarte escuchando.',
    `5. **Los addons no son obligatorios.** Son herramientas que apoyan el progreso interno de la hermandad. Si aspirás a crecer en el juego y en la hermandad, te recomendamos instalarlos y revisarlos periódicamente.\n${recommendedAddons}`,
    '6. **Realizá el registro de tu personaje** para que podamos identificarte en Discord.',
    `Seguí estas reglas y las publicadas en ${informationChannel}.`,
  ].join('\n\n'),
  en: [
    '1. **Treat everyone with respect.** Jokes are fine as long as everyone is comfortable. Avoid insults, harassment, and discrimination on Discord, in the game, and in any other communication channel.',
    '2. **Talk calmly about any problems.** If the issue remains unresolved, contact an officer privately. Keep arguments out of general chat and avoid interrupting activities.',
    '3. **Use each channel for its intended purpose.** Avoid spam and unnecessary mentions. During dungeons, raids, and events, make sure everyone can hear instructions in voice chat.',
    '4. **Discord is required.** When playing with the guild, join a voice channel even if you are alone. If you cannot speak, you can listen.',
    `5. **Addons are optional.** They are tools that help the guild progress. If you want to grow in the game and in the guild, we recommend installing and checking them regularly.\n${recommendedAddons}`,
    '6. **Register your character** so we can identify you on Discord.',
    `Follow these rules and those posted in ${informationChannel}.`,
  ].join('\n\n'),
};
