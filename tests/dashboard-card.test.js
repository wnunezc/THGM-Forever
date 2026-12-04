import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardPayload, summarizeRoster } from '../src/dashboard-card.js';

test('El gráfico renderiza los nombres de clase y separa los niveles en sus límites exactos', async () => {
  const roster = { members: [19, 20, 39, 40, 59, 60].map(level => ({
    character: { level, playable_class: { id: 7 } },
  })) };
  const snapshot = summarizeRoster(roster, new Map([[7, 'Chamán']]), 'es');
  assert.deepEqual(snapshot.levels, [['1–19', 1], ['20–39', 2], ['40–59', 2], ['60', 1]]);
  assert.equal(snapshot.averageLevel, 39.5);

  const guild = { name: 'Hermandad de prueba' };
  const card = await dashboardPayload('123', guild, snapshot, 'es');
  const other = await dashboardPayload('123', guild, { ...snapshot, classes: [['Cazador', 6]] }, 'es');
  assert.notDeepEqual(card.files[0].attachment, other.files[0].attachment, 'Las etiquetas deben cambiar los píxeles del gráfico');
  assert.match(card.files[0].description, /Chamán 6/);
  assert.deepEqual(card.embeds[0].toJSON().fields.map(({ value }) => value), ['39,5', '1']);
});
