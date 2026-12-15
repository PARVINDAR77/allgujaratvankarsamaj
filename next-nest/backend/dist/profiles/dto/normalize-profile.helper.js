"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GUJARAT_DISTRICT_ALIASES = void 0;
exports.normalizeGender = normalizeGender;
exports.normalizeMaritalStatus = normalizeMaritalStatus;
exports.expandDistrictAliases = expandDistrictAliases;
const profile_enums_1 = require("../../common/enums/profile.enums");
function normalizeGender(val) {
    if (val === null || val === undefined)
        return undefined;
    const s = String(val).trim().toUpperCase();
    if (!s)
        return undefined;
    if (s === "FEMALE" ||
        s === "BRIDE" ||
        s === "GIRL" ||
        s === "WOMAN" ||
        s.includes("FEMALE") ||
        s.includes("BRIDE") ||
        s.includes("GIRL") ||
        s.includes("સ્ત્રી") ||
        s.includes("કન્યા") ||
        s.includes("યુવતી") ||
        s.includes("છોકરી") ||
        s.includes("દીકરી") ||
        s.includes("મહિલા")) {
        return profile_enums_1.Gender.FEMALE;
    }
    if (s === "MALE" ||
        s === "GROOM" ||
        s === "BOY" ||
        s === "MAN" ||
        s.includes("MALE") ||
        s.includes("GROOM") ||
        s.includes("BOY") ||
        s.includes("પુરુષ") ||
        s.includes("વર") ||
        s.includes("યુવક") ||
        s.includes("છોકરો") ||
        s.includes("દીકરો")) {
        return profile_enums_1.Gender.MALE;
    }
    if (s === "OTHER" || s.includes("OTHER") || s.includes("અન્ય")) {
        return profile_enums_1.Gender.OTHER;
    }
    return undefined;
}
function normalizeMaritalStatus(val) {
    if (val === null || val === undefined)
        return undefined;
    const s = String(val).trim().toUpperCase();
    if (!s || s === "ALL" || s === "ANY")
        return undefined;
    if (s.includes("SEPARAT") ||
        s.includes("AWAITING") ||
        s.includes("રાહમાં") ||
        s.includes("પ્રક્રિયા")) {
        return profile_enums_1.MaritalStatus.SEPARATED;
    }
    if (s.includes("DIVORC") || s.includes("છૂટાછેડા")) {
        return profile_enums_1.MaritalStatus.DIVORCED;
    }
    if (s.includes("WIDOW") || s.includes("વિધવા") || s.includes("વિધુર")) {
        return profile_enums_1.MaritalStatus.WIDOWED;
    }
    if (s.includes("NEVER") ||
        s.includes("UNMARRIED") ||
        s.includes("SINGLE") ||
        s.includes("અપરિણીત") ||
        s.includes("અવિવાહિત")) {
        return profile_enums_1.MaritalStatus.NEVER_MARRIED;
    }
    if ((s.includes("MARRIED") && !s.includes("NEVER") && !s.includes("UN")) ||
        (s.includes("પરિણીત") && !s.includes("અપરિણીત")) ||
        (s.includes("વિવાહિત") && !s.includes("અવિવાહિત"))) {
        return profile_enums_1.MaritalStatus.MARRIED;
    }
    return undefined;
}
exports.GUJARAT_DISTRICT_ALIASES = {
    ahmedabad: ["Ahmedabad", "Ahemdabad", "Ahmedavad", "Ahmadabad", "અમદાવાદ"],
    sabarkantha: ["Sabarkantha", "Sabar Kantha", "Sabrkantha", "સાબરકાંઠા"],
    banaskantha: ["Banaskantha", "Banas Kantha", "બનાસકાંઠા"],
    mehsana: ["Mehsana", "Mahesana", "મહેસાણા"],
    gandhinagar: ["Gandhinagar", "ગાંધીનગર"],
    aravalli: ["Aravalli", "Arvalli", "અરવલ્લી"],
    surat: ["Surat", "સુરત"],
    vadodara: ["Vadodara", "Baroda", "વડોદરા"],
    rajkot: ["Rajkot", "રાજકોટ"],
    anand: ["Anand", "આણંદ"],
    kheda: ["Kheda", "ખેડા"],
    patan: ["Patan", "પાટણ"],
    bhavnagar: ["Bhavnagar", "ભાવનગર"],
    jamnagar: ["Jamnagar", "જામનગર"],
    junagadh: ["Junagadh", "જૂનાગઢ"],
    kutch: ["Kutch", "Kachchh", "કચ્છ"],
    bharuch: ["Bharuch", "ભરૂચ"],
    navsari: ["Navsari", "નવસારી"],
    valsad: ["Valsad", "વલસાડ"],
    surendranagar: ["Surendranagar", "સુરેન્દ્રનગર"],
    panchmahal: ["Panchmahal", "Panchmahals", "પંચમહાલ"],
    dahod: ["Dahod", "દાહોદ"],
    amreli: ["Amreli", "અમરેલી"],
    morbi: ["Morbi", "મોરબી"],
    mahisagar: ["Mahisagar", "મહીસાગર"],
    "chhota udaipur": ["Chhota Udaipur", "છોટા ઉદેપુર"],
    "gir somnath": ["Gir Somnath", "ગીર સોમનાથ"],
    botad: ["Botad", "બોટાદ"],
    "devbhoomi dwarka": ["Devbhoomi Dwarka", "Dwarka", "દેવભૂમિ દ્વારકા"],
    porbandar: ["Porbandar", "પોરબંદર"],
    narmada: ["Narmada", "નર્મદા"],
    tapi: ["Tapi", "તાપી"],
    dang: ["Dang", "Dangs", "ડાંગ"],
};
function expandDistrictAliases(raw) {
    if (!raw || typeof raw !== "string")
        return [];
    const trimmed = raw.trim();
    if (!trimmed)
        return [];
    const strippedAll = trimmed.replace(/\s*\([^)]*\)/g, "").trim();
    const lowerAll = strippedAll.toLowerCase();
    if (!strippedAll ||
        lowerAll === "all" ||
        lowerAll === "any" ||
        lowerAll === "all gujarat" ||
        lowerAll.startsWith("select ")) {
        return [];
    }
    const terms = new Set();
    const parts = strippedAll
        .split("/")
        .map((p) => p.trim())
        .filter(Boolean);
    for (const part of parts) {
        const key = part.toLowerCase();
        terms.add(part);
        if (exports.GUJARAT_DISTRICT_ALIASES[key]) {
            for (const alias of exports.GUJARAT_DISTRICT_ALIASES[key]) {
                terms.add(alias);
            }
        }
        else {
            for (const aliasList of Object.values(exports.GUJARAT_DISTRICT_ALIASES)) {
                if (aliasList.some((a) => a.toLowerCase() === key)) {
                    for (const alias of aliasList) {
                        terms.add(alias);
                    }
                    break;
                }
            }
        }
    }
    const parenMatch = trimmed.match(/\(([^)]+)\)/);
    if (parenMatch && parenMatch[1]) {
        for (const inner of parenMatch[1].split("/").map((p) => p.trim())) {
            const innerLower = inner.toLowerCase();
            if (inner.length >= 2 &&
                innerLower !== "all" &&
                innerLower !== "any" &&
                !inner.includes("તમામ") &&
                !inner.includes("બધા")) {
                terms.add(inner);
            }
        }
    }
    return Array.from(terms);
}
//# sourceMappingURL=normalize-profile.helper.js.map