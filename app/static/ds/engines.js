/* A link that opens one engine: /lab/?engine=cfm56, with optional view, layout, station and units. Loaded before a laboratory's
   own script, so the first thing it solves is the engine that was asked for. The engines are in ds/engines.json, which
   teardown/build_engines.py writes. Anything the link asks for that does not exist is reported, never guessed. */
(function () {
  'use strict';
  const LAB = document.currentScript.dataset.lab;
  const NAMES = {propulsion: ['PropulsionLab', '/lab/'], piston: ['PistonLab', '/piston/'], thrust: ['ThrustLab', '/thrust/']};
  const parse = () => {
    const q = new URLSearchParams(location.search);
    return {engine: q.get('engine'), view: q.get('view'), layout: q.get('layout'), station: q.get('station'), units: q.get('units')?.toUpperCase() ?? null, version: q.get('v')};
  };
  const first = parse();
  if (first.units === 'SI' || first.units === 'US') {
    try {
      localStorage.setItem('pl_units', first.units);
    } catch { /* storage blocked: the page keeps its own units */ }
  }
  const all = fetch('/lab/ds/engines.json?v=1').then((r) => (r.ok ? r.json() : Promise.reject(new Error('missing'))));
  const same = (a, b) => (a == null && b == null) || (typeof b === 'boolean' && a != null && !!Number(a) === b) || (typeof b === 'object' && b ? Object.keys(b).every((k) => same(a?.[k], b[k])) : typeof b === 'number' ? Math.abs(Number(a) - b) <= 1e-6 * Math.max(1, Math.abs(b)) : a === b);
  const api = {
    lab: LAB, asked: first, notes: [], open: null, list: {},
    /** the engine the address asks for, or null with the reason noted */
    async find(id = first.engine) {
      if (!id) return null;
      let d;
      try {
        d = await all;
      } catch {
        api.notes.push('The list of engines could not be loaded, so the laboratory opened with its own starting engine.');
        return null;
      }
      if (d[LAB][id]) return (api.open = {id, ...d[LAB][id]});
      const other = Object.keys(NAMES).find((k) => d[k][id]);
      api.notes.push(other ? `${d[other][id].name} belongs to ${NAMES[other][0]}. Open it there: ${NAMES[other][1]}?engine=${id}` : `There is no engine called ${id} here. The laboratory opened with its own starting engine.`);
      return null;
    },
    /** is the solver input still that engine's? Only what the laboratory lets you set is compared */
    unchanged: (input) => !!api.open?.input && !!input && Object.keys(input).every((k) => !(k in api.open.input) || k === 'include_trace' || same(input[k], api.open.input[k])
      // a form shows a number for a stage that is switched off; it is not used
      || (/^afterburner_/.test(k) && input.use_afterburner === false) || (/^third_stream_/.test(k) && input.third_stream === false)),
  };
  all.then((d) => (api.list = d[LAB])).catch(() => {});
  if (first.version && !/^[01]$/.test(first.version)) api.notes.push(`This link was made by a newer version of the site (format ${first.version}). It was read as far as possible.`);
  window.DASEngines = api;
})();
