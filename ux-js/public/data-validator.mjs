import fs from 'node:fs';

function controlListToJson(data) {
    const countries = [];
    const airports = [];
    const firs = [];
    const uirs = [];

    function parseCountryEntry(parts) {
        countries.push({
            name: parts[0],
            icao: parts[1],
            fir_suffix: parts[2],
        });
    }

    function parseAirportEntry(parts) {
        airports.push({
            icao: parts[0],
            name: parts[1],
            latitude: parseFloat(parts[2]),
            longitude: parseFloat(parts[3]),
            iata_lid: parts[4],
            fir: parts[5],
            is_pseudo: parseInt(parts[6]),
        });
    }

    function parseFirEntry(parts) {
        firs.push({
            icao: parts[0],
            name: parts[1],
            callsign_prefix: parts[2],
            fir_boundary: parts[3],
        });
    }

    function parseUirEntry(parts) {
        uirs.push({
            icao: parts[0],
            name: parts[1],
            firs: parts[2].split(','),
        });
    }

    const lines = data.split('\r\n');
    let parser = (_parts) => {};

    lines.forEach((value) => {
        switch (value[0]) {
            case undefined:
            case ';':
                return;
            case '[':
                switch (value) {
                    case '[Countries]':
                        parser = parseCountryEntry;
                        break;
                    case '[Airports]':
                        parser = parseAirportEntry;
                        break;
                    case '[FIRs]':
                        parser = parseFirEntry;
                        break;
                    case '[UIRs]':
                        parser = parseUirEntry;
                        break;
                    default:
                        console.warn(`ControlStations: unknown section ${value}`);
                        parser = () => {};
                }
                break;
            default:
                parser(value.split('|'));
        }
    });

    return { countries, airports, firs, uirs };
}

const text = fs.readFileSync('VATSpy.dat', { encoding: 'utf-8' });
const obj = controlListToJson(text);
console.info('Loaded VATSpy.dat');

const boundaries = JSON.parse(fs.readFileSync('Boundaries.geojson', { encoding: 'utf-8' }));
console.info('Loaded Boundaries.geojson');

console.info('--------------------------------------------------------------------------------');

const airports_icao = new Map();
const airports_lid = new Map();
obj.airports.forEach(value => {
    const airports = airports_icao.get(value.icao);
    if (airports) {
        airports.push(value);
    } else {
        airports_icao.set(value.icao, [ value ]);
    }

    if (value.iata_lid.length > 0) {
        const airports = airports_lid.get(value.iata_lid);
        if (airports) {
            airports.push(value);
        } else {
            airports_lid.set(value.iata_lid, [ value ]);
        }
    }
});

const firs_icao = new Map();
const firs_callsign = new Map();
obj.firs.forEach(value => {
    const firs = firs_icao.get(value.icao);
    if (firs) {
        firs.push(value);
    } else {
        firs_icao.set(value.icao, [ value ]);
    }

    if (value.callsign_prefix.length > 0) {
        const firs = firs_callsign.get(value.callsign_prefix);
        if (firs) {
            firs.push(value);
        } else {
            firs_callsign.set(value.callsign_prefix, [ value ]);
        }
    }
});

const uirs_icao = new Map();
obj.uirs.forEach(value => {
    const uirs = uirs_icao.get(value.icao);
    if (uirs) {
        uirs.push(value);
    } else {
        uirs_icao.set(value.icao, [ value ]);
    }
});

const boundaries_icao = new Map();
boundaries.features.forEach(value => {
    const boundaries = boundaries_icao.get(value.properties.id);
    if (boundaries) {
        boundaries.push(value);
    } else {
        boundaries_icao.set(value.properties.id, [ value ]);
    }
});

console.info(`Airports: total: ${obj.airports.length} ICAOs: ${airports_icao.size} IATA/LIDs: ${airports_lid.size}`);
console.info(`FIRs: total: ${obj.firs.length} ICAOs: ${firs_icao.size} Callsigns: ${firs_callsign.size}`);
console.info(`UIRs: total: ${obj.uirs.length} ICAOs: ${uirs_icao.size}`);
console.info(`FIR boundaries: total: ${boundaries.features.length} ICAO: ${boundaries_icao.size}`);

console.info('--------------------------------------------------------------------------------');
console.info('Airport uniqueness by ICAO+LID:');
console.info();

airports_icao.forEach(value => {
    if (value.length < 2) {
        return;
    }

    const unique_lids = new Map();
    value.forEach(ent => {
        const d = unique_lids.get(ent.iata_lid);
        if (d) {
            if (!d.is_pseudo && !ent.is_pseudo) {
                console.warn(`${ent.icao} has duplicate IATA/LID '${ent.iata_lid}'`);
            }
        } else {
            unique_lids.set(ent.iata_lid, ent);
        }
    });

    const orig = value[0];
    const arr = value.slice(1);

    arr.forEach(ent => {
        if (ent.longitude !== orig.longitude || ent.latitude !== orig.latitude) {
            console.warn(`${ent.icao}/'${ent.iata_lid}' + ${orig.icao}/'${ent.iata_lid}': coordinates do not match`);
        }
    });
});

console.info('--------------------------------------------------------------------------------');
console.info('Airport LID duplicates:');
console.info();

airports_lid.forEach(value => {
    if (value.length < 2) {
        return;
    }
    const obj = value[0];
    console.info(`${obj.iata_lid} is shared by ${value.map(value => value.icao).join(', ')}`);
});

console.info('--------------------------------------------------------------------------------');
console.info(`FIR's callsign prefix duplicates:`);
console.info();

firs_icao.forEach(value => {
    if (value.length < 2) {
        return;
    }

    const callsigns = new Map();
    value.forEach(ent => {
        const d = callsigns.get(ent.callsign_prefix);
        if (d) {
            console.warn(`${ent.icao} has duplicate callsign prefix '${ent.callsign_prefix}'`);
        } else {
            callsigns.set(ent.callsign_prefix, ent);
        }
    });
});

console.info('--------------------------------------------------------------------------------');
console.info('Airport ownership verification:');
console.info();

obj.airports.forEach(value => {
    if (firs_icao.has(value.fir)) {
        return;
    }
    if (airports_icao.has(value.fir)) {
        console.warn(`${value.icao} is owned by airport ${value.fir}`);
    } else if (airports_lid.has(value.fir)) {
        console.warn(`${value.icao} is owned by airport ${value.fir}`);
    } else if (uirs_icao.has(value.fir)) {
        console.warn(`${value.icao} is owned by UIR ${value.fir}`);
    } else {
        console.warn(`${value.icao}: FIR ${value.fir} does not exist`);
    }
});

console.info('--------------------------------------------------------------------------------');
console.info('UIR - FIR search:');
console.info();

obj.uirs.forEach(value => {
    value.firs.forEach(fir_icao => {
        const firs = firs_icao.get(fir_icao);
        if (firs) {
            return;
        }

        if (airports_icao.has(value.fir)) {
            console.warn(`${value.icao}: expected FIR, got airport ${value.fir}`);
        } else if (airports_lid.has(value.fir)) {
            console.warn(`${value.icao}: expected FIR, got airport ${value.fir}`);
        } else {
            console.warn(`${value.icao}: FIR ${value.fir} does not exist`);
        }
    });
});

console.info('--------------------------------------------------------------------------------');
console.info('FIR boundary search:');
console.info();

obj.firs.forEach(value => {
    if (!boundaries_icao.has(value.fir_boundary)) {
        console.warn(`No matching boundary for FIR ${value.icao}`);
    }
});

console.info('--------------------------------------------------------------------------------');
console.info('Name pattern validation:');
console.info();

obj.airports.forEach(value => {
    const icao = value.icao;
    const iata_lid = value.iata_lid;

    let parts = icao.split(/[-_]/);
    if (parts.length > 1 || icao.length > 4) {
        console.warn(`Airport ICAO ${icao} does not match`);
    }

    parts = iata_lid.split(/[-_]/);
    if (parts.length > 2) {
        console.warn(`Airport IATA/LID ${iata_lid} does not match`);
    }
});

obj.firs.forEach(value => {
    const name = value.icao;
    let parts = name.split(/[-_]/);
    if (parts.length > 2) {
        console.warn(`FIR ICAO ${name} does not match`);
    }

    parts = name.split(/[-_]/);
    if (parts.length > 2) {
        console.warn(`FIR callsign prefix ${name} does not match`);
    }
});

obj.uirs.forEach(value => {
    const name = value.icao;
    const parts = name.split(/[-_]/);
    if (parts.length > 2) {
        console.warn(`UIR ICAO ${name} does not match`);
    }
});

obj.countries.forEach(value => {
    const code = value.icao;
    if (code.length > 2) {
        console.warn(`Country code ${code} does not match`);
    }
});

console.info('--------------------------------------------------------------------------------');
// add test - check unique ICAO and IATA/LID on two-level map
