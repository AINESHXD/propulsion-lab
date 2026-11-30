// Real liquid rocket engines, as ThrustLab solver inputs (gallery.json, which the tests also read and compare with
// app/engine_core/rocket/gallery.py), with the hardware the solver does not model: injector type, nozzle cooling,
// turbopump layout and approximate published shaft speeds.
import data from './gallery.json';

export const GALLERY = data;
