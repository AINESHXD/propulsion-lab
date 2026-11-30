// What each part is and what it is doing in this engine. Numbers come from the ThrustLab solve (R.out, R.ch,
// R.cyc), the layout that placed the part (R) and the hardware in the gallery (R.hw); where a part is drawn but not
// modelled, the card says so.
const f = (v, d = 0) => (v == null || !isFinite(v) ? '-' : v.toLocaleString(undefined, {minimumFractionDigits: d, maximumFractionDigits: d}));
const mm = (m) => `${f(m * 1e3)} mm`;
const MPa = (p) => `${f(p / 1e6, p < 1e6 ? 2 : 1)} MPa`;
const card = (text, rows = [], note = '') =>
  `<p>${text}</p>${rows.length ? `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : ''}${note ? `<p class="pnote">${note}</p>` : ''}`;
const NOT_MODELLED = 'Drawn for layout and motion; the solver does not model this part’s loads or flow.';
const NAME = {LOX: 'liquid oxygen', RP1: 'RP-1 kerosene', LH2: 'liquid hydrogen', LCH4: 'liquid methane'};

export function partInfo(id, meta, R) {
  const ch = R.ch;
  const cyc = R.cyc;
  const st = (sid) => R.stations.find((s) => s.id === sid);
  const tp = R.tps.find((t) => t.id === meta.tp) ?? R.tps[0];
  const pump = tp?.pumps.find((p) => p.p === meta.pump);
  const gas = R.gasAt(0);
  const eps = R.eps;
  const twin = R.nCh > 1 ? ' (one of two; the solver treats both as one chamber of their combined throat)' : '';
  const L = {
    chamber: ['Thrust chamber', card(`Where the propellants burn, at ${MPa(R.Pc)} and ${f(R.Tc)} K. Its volume is set by the characteristic length L* (chamber volume over throat area), long enough for the droplets to vaporise and react before the throat${twin}.`,
      [['Chamber pressure', MPa(R.Pc)], ['Chamber temperature', `${f(R.Tc)} K`], ['Inner diameter', mm(2 * R.rc)], ['Contraction ratio', f((R.rc / R.rt) ** 2, 2)], ['Cylinder length', mm(R.Lcyl)], ['c*', `${f(ch.cstar_m_s)} m/s`]],
      'The outer nickel jacket carries the pressure; the copper liner inside carries the heat.'), 'casing'],
    liner: ['Copper liner', card(`The hot wall. Copper alloy conducts the heat flux (tens of MW per square metre at the throat) into coolant channels milled into its back, so the gas side stays near 750 K while the gas is at ${f(R.Tc)} K.`,
      [['Gas at the throat', `${f(gas.T)} K, ${MPa(gas.p)}`], ['Coolant', NAME[R.fuel] ?? R.fuel]], 'Wall temperature is a representative figure; ThrustLab has no heat-transfer model yet.'), 'casing'],
    channels: ['Coolant channels', card(`The fuel flows through these channels on its way to the injector, picking up the heat that would melt the liner: regenerative cooling, because the heat goes back into the propellant.`,
      [['Coolant in', `${f(st('pump-fuel')?.Tt)} K`], ['Coolant out (representative)', `${f(st('jacket')?.Tt)} K`], ['Coolant pressure', MPa(st('jacket')?.Pt)]], NOT_MODELLED), 'casing'],
    nozzle: ['Nozzle', card(`The bell turns the chamber's heat into speed. Rao's 80 % bell: it starts at ${f((R.thn * 180) / Math.PI)} degrees and turns the flow back to ${f((R.the * 180) / Math.PI, 1)} degrees at the exit, so it is 80 % of the length of a 15-degree cone for nearly ideal thrust.`,
      [['Area ratio', f(eps, 1)], ['Exit diameter', mm(2 * R.re)], ['Length below throat', mm(R.Ln)], ['Exit Mach', f(ch.exit_mach, 2)], ['Exit pressure', `${f(ch.exit_pressure_Pa / 1000, 1)} kPa`], ['Divergence factor', f(ch.divergence_factor, 3)]]), 'casing'],
    tubes: ['Tube-wall nozzle', card(`Hundreds of thin tubes brazed side by side form the bell, the fuel running through them. Each tube widens down the bell to keep the wall closed as the circumference grows.`,
      [['Tubes', `${f(R.hw.tubes)}${R.hw.tubes > 220 ? '' : ''}`], ['Tube width at the exit', mm((Math.PI * 2 * R.re) / (R.hw.tubes ?? 180))]], 'Fewer tubes are drawn on the lowest quality setting.'), 'casing'],
    hoop: ['Stiffening hoop', card('Bands round the bell carry the side loads (and, at sea level, the buckling load of the overexpanded flow) so the thin wall keeps its shape.', [], NOT_MODELLED), 'casing'],
    extension: ['Nozzle extension', card(R.fuel === 'LH2' ? 'Uncooled carbon-carbon that sheds its heat by radiating it, glowing orange in vacuum. It stretches the area ratio far beyond what a cooled wall could reach at this weight.' : 'The lower bell, cooled by the turbine exhaust: the gas generator’s gas enters through the torus manifold and flows down the wall as a cool film before leaving at the exit.',
      [['Starts at area ratio', f(R.hw.extension_from_eps)], ['Ends at area ratio', f(eps)]], NOT_MODELLED), 'casing'],
    core: ['Combustion gas', card(`The gas expanding through the chamber and nozzle, coloured by its temperature: ${f(R.Tc)} K in the chamber, ${f(gas.T)} K at the throat, ${f(ch.exit_temperature_K)} K at the exit, where it leaves at ${f(ch.exit_velocity_m_s)} m/s.`,
      [['Mass flow', `${f(R.mdot, 1)} kg/s${R.nCh > 1 ? ' per chamber' : ''}`], ['Ratio of specific heats', f(R.gam, 3)], ['Molar mass', `${f(ch.chamber_molar_mass, 1)} kg/kmol`]]), 'casing'],
    faceplate: ['Injector faceplate', card(`The copper face the elements open through. It meters the propellants into the chamber and atomises them; its pressure drop (about a fifth of chamber pressure) isolates the feed system from chamber pressure swings.`, [['Injector pressure', MPa(1.2 * R.Pc)]], NOT_MODELLED), 'injector'],
    elements: ['Injector elements', card(`Coaxial elements: ${R.fuel === 'LH2' || R.fuel === 'LCH4' ? 'the fuel, as gas, flows fast round a slower central stream of oxygen and shreds it into droplets' : 'each mixes a jet of oxidiser with fuel'}. Their pattern sets how evenly the chamber burns.`, [['Elements', f(meta.n ?? R.hw.elements)]], 'Fewer are drawn than the real count at lower quality settings.'), 'injector'],
    pintle: ['Pintle injector', card('A single central post: fuel sprays out radially through slots and the oxidiser flows down its outside to meet it. Simple, stable against combustion instability, and easy to throttle.', [], NOT_MODELLED), 'injector'],
    baffles: ['Injector baffles', card('Plates standing proud of the face break up the transverse acoustic modes that once destroyed F-1 chambers in testing; the baffles were the fix.', [], NOT_MODELLED), 'injector'],
    dome: ['Injector dome', card('The oxidiser (or hot-gas) manifold above the faceplate, spreading the flow evenly over the elements.', [['Pressure', MPa(1.2 * R.Pc)]], NOT_MODELLED), 'injector'],
    igniter: ['Igniter', card('The augmented spark igniter: a small torch of hydrogen and oxygen lit by spark plugs, firing down the centre of the injector to light the main chamber.', [], NOT_MODELLED), 'injector'],
    gimbal: ['Gimbal bearing', card('The ball-and-socket joint the whole thrust load passes through into the vehicle, letting the engine swivel to steer.', [['Thrust through it', `${f(R.out.thrust_here_N / 1000)} kN`]], NOT_MODELLED), 'gimbal'],
    actuator: ['Gimbal actuator', card('Two actuators at right angles push the chamber to swivel it a few degrees on the gimbal, steering the vehicle.', [], NOT_MODELLED), 'gimbal'],
    stand: ['Test stand', card('A thrust wall the gimbal bolts to, with the engine fired horizontally.', [], NOT_MODELLED), 'stand'],
  };
  if (tp) {
    const pumpRows = (p) => [['Pressure rise', MPa(p.dp)], ['Stages', f(p.stages)], ['Shaft speed', `${f((p.w * 60) / (2 * Math.PI))} rpm`], ['Tip speed per stage', `${f(p.U)} m/s`], ['Impeller diameter', mm(2 * p.r)], ['Power', `${f(p.power / 1e6, 1)} MW`]];
    const tb = tp.turbine;
    L.impeller = ['Pump impeller', card(`Spins the ${NAME[pump?.p === 'ox' ? R.ox : R.fuel] ?? 'propellant'} outward and raises its pressure. Its size follows from the head each stage must make: at a head coefficient of 0.5 a stage needs a tip speed of the square root of twice the pressure rise over the density, and the shaft speed sets the diameter.`, pump ? pumpRows(pump) : []), 'rotor'];
    L.inducer = ['Inducer', card('A slow-turning helix in front of the impeller that raises the pressure just enough that the propellant does not boil (cavitate) at the impeller blades. It lets the tanks run at low pressure and so be light.', [], NOT_MODELLED), 'rotor'];
    L.volute = ['Volute', card('The spiral casing that collects the flow leaving the impeller and slows it, turning speed into pressure.', pump ? [['Outlet pressure', MPa(pump.dp + 0.3e6)]] : [], NOT_MODELLED), 'rotor'];
    L.turbine = ['Turbine', card(`Drives the pumps. ${cyc?.cycle === 'gas_generator' ? `Gas from the generator expands through it at a pressure ratio of ${f(tb.pressure_ratio, 1)} and is then thrown away, which is the cycle’s cost.` : cyc?.cycle === 'expander' ? 'Warm hydrogen from the cooling jacket drives it; nothing is burned to power the pumps.' : `Preburner gas passes through at a small pressure ratio (${f(tb.pressure_ratio, 2)}) and goes on to the main chamber, so nothing is wasted.`}`,
      [['Power', `${f((tb.power_W ?? 0) / 1e6, 1)} MW`], ['Inlet temperature', `${f(tb.inlet_K)} K`], ['Gas flow', `${f(tb.flow_kg_s, 1)} kg/s`], ['Pressure ratio', f(tb.pressure_ratio, 2)], ['Shaft speed', `${f(tp.rpm)} rpm`], ['Tip diameter', mm(2 * tb.r)]]), 'rotor'];
    L['turbine-disc'] = ['Turbine disc', card('Holds the turbine blades against the centrifugal load at full speed.', [['Shaft speed', `${f(tp.rpm)} rpm`]], NOT_MODELLED), 'rotor'];
    L.shaft = ['Turbopump shaft', card(`Carries the turbine's power to the pumps${tp.gear ? '; the oxidiser pump runs through a gear at a lower speed' : ''}.`, [['Speed', `${f(tp.rpm)} rpm (approximate published figure)`]], NOT_MODELLED), 'rotor'];
    L['turbine-housing'] = ['Turbine housing', card('Holds the hot gas round the turbine rows.', [['Inlet temperature', `${f(tb.inlet_K)} K`]], NOT_MODELLED), 'rotor'];
    L['pump-housing'] = ['Pump housing', card('The pump casings and inlets.', [], NOT_MODELLED), 'rotor'];
    L.gearbox = ['Gearbox', card(`Steps the shaft down by ${f(tp.gear, 1)} for the oxygen pump: dense oxygen needs far less tip speed than light hydrogen.`, [], NOT_MODELLED), 'rotor'];
  }
  const tbOf = (side) => (cyc?.turbines ?? []).find((x) => x.gas === side) ?? cyc?.turbines?.[0];
  L.preburner = ['Preburner', card(`Burns a little of one propellant with all (or most) of the other at a very ${meta.side === 'ox' ? 'oxygen' : 'fuel'}-rich mixture, so the gas is cool enough (${f(tbOf(meta.side)?.inlet_K)} K) for the turbine blades.`,
    [['Mixture ratio', f(tbOf(meta.side)?.preburner_mixture_ratio, 2)], ['Gas flow', `${f(tbOf(meta.side)?.flow_kg_s, 1)} kg/s`], ['Turbine inlet', `${f(tbOf(meta.side)?.inlet_K)} K`]]), 'combustor'];
  L['preburner-flame'] = L.preburner;
  L['hot-gas-duct'] = ['Hot-gas duct', card('Carries the turbine exhaust, still mostly unburned propellant, on to the main injector, where it burns at full mixture ratio. This is what makes the cycle closed.', [], NOT_MODELLED), 'combustor'];
  L['gas-generator'] = ['Gas generator', card(`A small rocket engine that drives the turbine: it burns ${f((cyc?.gas_generator_fraction ?? 0) * 100, 1)} % of the propellant fuel-rich, at ${f(cyc?.turbines?.[0]?.inlet_K)} K.`,
    [['Flow', `${f(cyc?.gas_generator_flow_kg_s, 1)} kg/s`], ['Mixture ratio', f(cyc?.gas_generator_mixture_ratio, 2)], ['Share of engine flow', `${f((cyc?.gas_generator_fraction ?? 0) * 100, 1)} %`]]), 'combustor'];
  L['gg-flame'] = L['gas-generator'];
  L['gg-feed'] = ['Generator outlet', card('Hot gas from the generator to the turbine inlet.', [], NOT_MODELLED), 'combustor'];
  L['turbine-exhaust'] = ['Turbine exhaust', card(`The spent turbine gas is dumped overboard at a low specific impulse (${f(cyc?.dump_isp_s)} s). That loss is why gas-generator engines trail staged-combustion ones.`, [['Dump Isp', `${f(cyc?.dump_isp_s)} s`], ['Flow', `${f(cyc?.gas_generator_flow_kg_s, 1)} kg/s`]]), 'combustor'];
  L['gg-plume'] = L['turbine-exhaust'];
  L['exhaust-manifold'] = ['Exhaust manifold', card('The torus that feeds the turbine exhaust into the nozzle extension, where it cools the wall before leaving with the main flow.', [], NOT_MODELLED), 'casing'];
  L['ext-flange'] = ['Extension joint', card('Where the extension meets the cooled nozzle.', [], NOT_MODELLED), 'casing'];
  L['coolant-inlet'] = ['Coolant inlet manifold', card('The fuel enters the cooling passages here and runs up the wall toward the injector.', [['Pressure', MPa(st('pump-fuel')?.Pt * 0.95)]], NOT_MODELLED), 'dress'];
  L['coolant-outlet'] = ['Coolant outlet manifold', card('The warmed fuel leaves the jacket here.', [['Temperature (representative)', `${f(st('jacket')?.Tt)} K`]], NOT_MODELLED), 'dress'];
  L['ox-inlet'] = ['Oxidiser inlet duct', card(`${NAME[R.ox] ?? R.ox} from the tank at ${MPa(0.3e6)}${R.ox === 'LOX' ? ', at 90 K, frosted over in the open air' : ''}.`, [['Flow', `${f(R.mOx, 1)} kg/s`]]), 'dress'];
  L['fuel-inlet'] = ['Fuel inlet duct', card(`${NAME[R.fuel] ?? R.fuel} from the tank.`, [['Flow', `${f(R.mFuel, 1)} kg/s`]]), 'dress'];
  L['ox-discharge'] = ['Oxidiser line', card('High-pressure oxidiser from the pump to the injector dome.', [['Pressure', MPa(st('pump-ox')?.Pt)], ['Flow', `${f(R.mOx, 1)} kg/s`]]), 'dress'];
  L['fuel-discharge'] = ['Fuel line', card('High-pressure fuel from the pump to the coolant inlet manifold.', [['Pressure', MPa(st('pump-fuel')?.Pt)], ['Flow', `${f(R.mFuel, 1)} kg/s`]]), 'dress'];
  L['coolant-return'] = ['Coolant return', card(cyc?.cycle === 'expander' ? 'Warm hydrogen from the jacket to the turbine: the expander cycle’s only power source.' : R.preburners.length ? 'Fuel from the jacket to the preburners.' : 'Fuel from the jacket to the injector.', [['Temperature (representative)', `${f(st('jacket')?.Tt)} K`]], NOT_MODELLED), 'dress'];
  L.mov = ['Main oxidiser valve', card('Opens and closes the oxidiser flow to the chamber; its opening sequence sets a smooth start.', [], NOT_MODELLED), 'dress'];
  L.mfv = ['Main fuel valve', card('Controls the fuel flow into the cooling jacket and on to the injector.', [], NOT_MODELLED), 'dress'];
  L.plume = ['Exhaust plume', card(`At ${f(R.ambient / 1000, R.ambient < 1000 ? 3 : 1)} kPa outside the ${f(ch.exit_pressure_Pa / 1000, 1)} kPa exit pressure, the jet is ${R.ambient < 50 ? 'in vacuum and blooms outward' : ch.exit_pressure_Pa > 1.15 * R.ambient ? 'underexpanded and keeps expanding outside the bell' : ch.exit_pressure_Pa < 0.87 * R.ambient ? 'overexpanded: the outside air squeezes it and shock diamonds form' : 'close to ideally expanded'}.${R.separated ? ' The exit pressure is under 40 % of ambient, so the flow may separate from the wall inside the bell.' : ''}`,
    [['Exit velocity', `${f(ch.exit_velocity_m_s)} m/s`], ['Exit temperature', `${f(ch.exit_temperature_K)} K`], ['Thrust here', `${f(R.out.thrust_here_N / 1000)} kN`], ['Isp here', `${f(R.out.isp_here_s, 1)} s`]], 'The plume’s shape and shock-cell spacing are drawn from the pressure ratio (Pack’s formula); see the console’s start-up CFD for a solved plume.'), 'plume'];
  const [name, html, lay] = L[id] ?? [id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), card(NOT_MODELLED), 'casing'];
  return {name, html, layer: lay};
}
