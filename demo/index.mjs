// Simulator: verhält sich wie echte Geräte, schaltet aber nichts
const L = ['on', 'brightness', 'color', 'kelvin'];
const list = [
  ['deckenlampe', 'Deckenlampe', 'light', L, { on: true, brightness: 70, kelvin: 2900, colorMode: 'temp', color: '#ffc58f' }],
  ['stehlampe', 'Stehlampe', 'light', L, { on: false, brightness: 40, color: '#ff7f5c', colorMode: 'color' }],
  ['kaffee', 'Kaffeemaschine', 'plug', ['on'], { on: false, powerW: 0 }],
  ['rollo', 'Rollo', 'cover', ['position'], { position: 100 }],
  ['heizung', 'Heizung', 'climate', ['targetTemp'], { temperature: 20.5, targetTemp: 21 }],
  ['haustuer', 'Haustür', 'lock', ['lock', 'latch'], { locked: true, battery: 82, open: false }],
  ['fenster', 'Fenster', 'sensor', [], { open: false, battery: 91 }],
  ['klima', 'Raumklima', 'sensor', [], { temperature: 21.4, humidity: 47, battery: 76 }]
];
export default {
  pollSec: 15,
  discover: () => list.map(([key, name, type, capabilities, state]) => ({ key, name, type, capabilities, state, brand: 'Simulator', address: { key } })),
  poll(ctx, d) {
    const t = d.state.temperature;
    if (t === undefined) return {};
    const goal = d.state.targetTemp ?? 21.5;
    return { temperature: Math.round((t + Math.sign(goal - t) * 0.1 * Math.random()) * 10) / 10 };
  },
  async command(ctx, d, c) {
    await new Promise((r) => setTimeout(r, 80));
    if (d.type === 'plug') return { powerW: c.on ? 1240 : 0 };
  }
};
