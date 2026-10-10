import type { Job } from "./engine";

/**
 * North American hay tools with a published working width.
 * Mowers use cutting width. Tedders use tedding width.
 * Rakes use the published raking width, and a range is stored at its narrow end.
 * Balers use tine-to-tine or the published inside pickup width, never the bale chamber.
 * Overlap is not part of a machine.
 */
export type Machine = {
  id: string;
  brand: string;
  model: string;
  jobs: Job[];
  widthFt: number;
  note: string;
  yours?: boolean;
};

const ft = (feet: number, inches = 0) => Math.round((feet + inches / 12) * 100) / 100;
const inch = (inches: number) => Math.round((inches / 12) * 100) / 100;
const meters = (m: number) => Math.round(m * 3.280839895 * 100) / 100;

function row(
  id: string,
  brand: string,
  model: string,
  jobs: Job[],
  widthFt: number,
  note: string,
  yours = false,
): Machine {
  return yours ? { id, brand, model, jobs, widthFt, note, yours: true } : { id, brand, model, jobs, widthFt, note };
}

const mow = ["mow"] as const;
const rake = ["rake"] as const;
const ted = ["ted"] as const;
const bale = ["bale"] as const;

export const EQUIPMENT: Machine[] = [
  // John Deere mower-conditioners. Cutting width from deere.com and the 2017 US/Canada price page.
  row("jd-s250", "John Deere", "S250", [...mow], ft(8, 2), "Side-pull cutting width 8 ft 2 in (2.5 m)."),
  row("jd-s300", "John Deere", "S300", [...mow], ft(9, 9), "Side-pull cutting width 9 ft 9 in (3 m)."),
  row("jd-c450", "John Deere", "C450", [...mow], ft(14, 6), "Center-pivot cutting width 14 ft 6 in (4.5 m)."),
  row(
    "jd-c500",
    "John Deere",
    "C500",
    [...mow],
    ft(16, 4),
    "Deere feature page says 16 ft 4 in (5 m). A comparison table also says 16 ft (4.9 m). Use + or − if your cutterbar is the 16 ft figure.",
  ),
  row(
    "jd-f310r",
    "John Deere",
    "F310R",
    [...mow],
    10.2,
    "Spec table cutting width 10.2 ft (3.1 m). The product card also says 9 ft 8 in (3 m).",
  ),
  row(
    "jd-f350r",
    "John Deere",
    "F350R",
    [...mow],
    11.5,
    "Spec table cutting width 11.5 ft (3.5 m). The product card also says 11 ft 5 in (3.5 m).",
  ),
  row("jd-f350m", "John Deere", "F350M", [...mow], ft(11, 6), "Front-mount cutting width 11 ft 6 in (3.5 m)."),
  row(
    "jd-r870r",
    "John Deere",
    "R870R",
    [...mow],
    27.2,
    "Triple system cutting width 27.2–28.5 ft (8.3–8.7 m), also written 27 ft 2 in–28 ft 5 in. Set to the narrow end. Use + to match the front-mower overlap.",
  ),
  row(
    "jd-r950r",
    "John Deere",
    "R950R",
    [...mow],
    29.9,
    "Triple system cutting width 29.9–31.2 ft (9.1–9.5 m). Set to the narrow end.",
  ),
  row(
    "jd-r990r",
    "John Deere",
    "R990R",
    [...mow],
    31.2,
    "Triple system cutting width 31.2–32.5 ft (9.5–9.9 m). One sheet stops the wide end at 32 ft. Set to 31.2.",
  ),
  row("jd-946", "John Deere", "946", [...mow], 13, "Center-pivot rotary cutting width 4.0 m (13 ft) on the September 2017 US and Canada price page."),

  // New Holland sickle Haybines. Cutterbar width from the New Holland spec sheet.
  row("nh-haybine-472", "New Holland", "Haybine 472", [...mow], ft(7, 3), "Cutterbar width 7 ft 3 in."),
  row("nh-haybine-488", "New Holland", "Haybine 488", [...mow], ft(9, 3), "Cutterbar width 9 ft 3 in."),
  row("nh-haybine-499", "New Holland", "Haybine 499", [...mow], ft(12, 3), "Cutterbar width 12 ft 3 in."),
  row("nh-h7150-14", "New Holland", "Haybine H7150 14 ft", [...mow], ft(14, 3), "Header cutting width 14 ft 3 in."),
  row("nh-h7150-16", "New Holland", "Haybine H7150 16 ft", [...mow], ft(16, 3), "Header cutting width 16 ft 3 in."),
  row("nh-h7150-18", "New Holland", "Haybine H7150 18 ft", [...mow], ft(18, 3), "Header cutting width 18 ft 3 in."),
  row(
    "nh-haybine-474",
    "New Holland",
    "Haybine 474",
    [...mow],
    7,
    "Sickle listed as 7 ft. A cutterbar spec sheet for this model was not with the 472, 488, and 499 table.",
  ),
  row(
    "nh-haybine-467",
    "New Holland",
    "Haybine 467",
    [...mow],
    7,
    "Sickle listed as 7 ft. This is the Haybine, not a round baler.",
  ),
  row("nh-haybine-477", "New Holland", "Haybine 477", [...mow], 7, "Sickle listed as 7 ft, grouped with the 472 and 478."),
  row("nh-haybine-478", "New Holland", "Haybine 478", [...mow], 7, "Sickle listed as 7 ft, grouped with the 472 and 477."),
  row("nh-haybine-479", "New Holland", "Haybine 479", [...mow], 9, "Sickle listed as 9 ft, grouped with the 488."),
  row(
    "nh-haybine-489",
    "New Holland",
    "Haybine 489",
    [...mow],
    9,
    "Sickle listed as 9 ft for the 489, 492, and 1465. Nudge the width if your pass measures different.",
  ),
  row("nh-haybine-492", "New Holland", "Haybine 492", [...mow], 9, "Sickle listed as 9 ft for the 489, 492, and 1465."),
  row("nh-haybine-1465", "New Holland", "Haybine 1465", [...mow], 9, "Sickle listed as 9 ft for the 489, 492, and 1465."),
  row("nh-haybine-495", "New Holland", "Haybine 495", [...mow], 12, "Sickle listed as 12 ft."),

  // New Holland disc mower-conditioners.
  row("nh-h7220", "New Holland", "H7220", [...mow], ft(9, 2), "MowMax cutting width 9 ft 2 in (2.8 m). Side-pull, rubber rolls."),
  row("nh-h7320", "New Holland", "H7320", [...mow], ft(9, 2), "MowMax cutting width 9 ft 2 in (2.8 m). Side-pull, flail conditioner."),
  row("nh-h7230", "New Holland", "H7230", [...mow], ft(10, 4), "MowMax cutting width 10 ft 4 in (3.2 m). The spec table also prints 3.16 m."),
  row("nh-h7330", "New Holland", "H7330", [...mow], ft(10, 4), "MowMax cutting width 10 ft 4 in (3.2 m). The spec table also prints 3.16 m."),
  row("nh-discbine-313", "New Holland", "Discbine 313", [...mow], 13, "Cutting width 13 ft 0 in (4.0 m). Older center-pivot, not the PLUS."),
  row("nh-discbine-316", "New Holland", "Discbine 316", [...mow], ft(16, 3), "Cutting width 16 ft 3 in (4.95 m). Older center-pivot, not the PLUS."),
  row("nh-discbine-310-plus", "New Holland", "Discbine 310 PLUS", [...mow], ft(10, 1), "Cutting width 10 ft 1 in (3.0 m)."),
  row("nh-discbine-312-plus", "New Holland", "Discbine 312 PLUS", [...mow], ft(11, 7), "Cutting width 11 ft 7 in (3.5 m)."),
  row("nh-discbine-313-plus", "New Holland", "Discbine 313 PLUS", [...mow], ft(13, 1), "Cutting width 13 ft 1 in (4.0 m)."),
  row("nh-discbine-316-plus", "New Holland", "Discbine 316 PLUS", [...mow], ft(16, 5), "Cutting width 16 ft 5 in (5.0 m)."),

  // Case IH disc mower-conditioners.
  row("cih-dc92", "Case IH", "DC92", [...mow], ft(9, 2), "Cutting width 9 ft 2 in (2.8 m)."),
  row("cih-dc93", "Case IH", "DC93", [...mow], ft(9, 2), "Cutting width 9 ft 2 in."),
  row("cih-dc102", "Case IH", "DC102", [...mow], ft(10, 4), "Cutting width 10 ft 4 in (3.16 m)."),
  row("cih-dc103", "Case IH", "DC103", [...mow], ft(10, 4), "Cutting width 10 ft 4 in."),
  row("cih-dc132", "Case IH", "DC132", [...mow], 13, "Cutting width 13 ft 0 in (4.0 m)."),
  row("cih-dc133", "Case IH", "DC133", [...mow], 13, "Cutting width 13 ft (4 m). The spec table also prints 156 in."),
  row("cih-dc135", "Case IH", "DC135", [...mow], ft(13, 1), "Cutting width 13 ft 1 in (4 m)."),
  row("cih-dc162", "Case IH", "DC162", [...mow], ft(15, 7), "Cutting width 15 ft 7 in (4.8 m)."),
  row("cih-dc163", "Case IH", "DC163", [...mow], 16, "Case IH lists 16 ft (4.9 m). The DC165 is a separate 16 ft 5 in model."),
  row("cih-dc165", "Case IH", "DC165", [...mow], ft(16, 5), "Cutting width 16 ft 5 in (5 m)."),

  // Kuhn disc mowers and mower-conditioners, kuhn-usa.com and the North American brochure.
  row("kuhn-gmd-16", "Kuhn", "GMD 16", [...mow], ft(5, 3), "Working width 5 ft 3 in (1.6 m)."),
  row("kuhn-gmd-20", "Kuhn", "GMD 20", [...mow], ft(6, 7), "Working width 6 ft 7 in (2.0 m)."),
  row("kuhn-gmd-24", "Kuhn", "GMD 24", [...mow], ft(7, 10), "Working width 7 ft 10 in (2.4 m)."),
  row("kuhn-gmd-28", "Kuhn", "GMD 28", [...mow], ft(9, 2), "Working width 9 ft 2 in (2.8 m)."),
  row("kuhn-gmd-240", "Kuhn", "GMD 240", [...mow], ft(7, 10), "Working width 7 ft 10 in (2.4 m)."),
  row("kuhn-gmd-280", "Kuhn", "GMD 280", [...mow], ft(9, 2), "Working width 9 ft 2 in (2.8 m)."),
  row("kuhn-gmd-310", "Kuhn", "GMD 310", [...mow], ft(10, 2), "Working width 10 ft 2 in (3.1 m)."),
  row("kuhn-gmd-2851-tl", "Kuhn", "GMD 2851 TL", [...mow], ft(8, 10), "Working width 8 ft 10 in (2.8 m)."),
  row("kuhn-gmd-3151-tl", "Kuhn", "GMD 3151 TL", [...mow], ft(10, 2), "Working width 10 ft 2 in (3.1 m)."),
  row("kuhn-gmd-3551-tl", "Kuhn", "GMD 3551 TL", [...mow], ft(11, 6), "Working width 11 ft 6 in (3.5 m)."),
  row("kuhn-gmd-4051-tl", "Kuhn", "GMD 4051 TL", [...mow], 13, "Working width 13 ft (4.0 m)."),
  row("kuhn-gmd-3511", "Kuhn", "GMD 3511", [...mow], ft(11, 6), "Working width 11 ft 6 in (3.5 m)."),
  row("kuhn-gmd-4011", "Kuhn", "GMD 4011", [...mow], 13, "Working width 13 ft (4.0 m)."),
  row("kuhn-gmd-4411", "Kuhn", "GMD 4411", [...mow], ft(14, 4), "Working width 14 ft 4 in (4.4 m) on kuhn-usa.com."),
  row("kuhn-gmd-5251-tc", "Kuhn", "GMD 5251 TC", [...mow], ft(17, 1), "Working width 17 ft 1 in."),
  row("kuhn-gmd-3125-f", "Kuhn", "GMD 3125 F", [...mow], ft(10, 2), "Front-mount working width 10 ft 2 in (3.1 m)."),
  row("kuhn-gmd-3525-f", "Kuhn", "GMD 3525 F", [...mow], ft(11, 6), "Front-mount working width 11 ft 6 in (3.5 m)."),
  row(
    "kuhn-gmd-8730",
    "Kuhn",
    "GMD 8730",
    [...mow],
    ft(27, 2),
    "Triple working width positions 27 ft 2 in, 27 ft 10 in, and 28 ft 10 in. Set to the narrow end.",
  ),
  row(
    "kuhn-gmd-10030",
    "Kuhn",
    "GMD 10030",
    [...mow],
    ft(31, 2),
    "Triple working width 31 ft 2 in to 32 ft 6 in (9.5–9.9 m). Set to the narrow end.",
  ),
  row("kuhn-fc-3125-df", "Kuhn", "FC 3125 DF", [...mow], ft(10, 2), "Working width 10 ft 2 in (3.10 m). Finger conditioner."),
  row("kuhn-fc-3525-df", "Kuhn", "FC 3525 DF", [...mow], ft(11, 6), "Working width 11 ft 6 in (3.5 m). Finger conditioner."),
  row("kuhn-fc-3525-rf", "Kuhn", "FC 3525 RF", [...mow], ft(11, 6), "Working width 11 ft 6 in (3.5 m). Rubber-roll conditioner."),
  row(
    "kuhn-fc-8830-d",
    "Kuhn",
    "FC 8830 D",
    [...mow],
    ft(27, 3),
    "Triple working width 27 ft 3 in to 28 ft 7 in. Set to the narrow end.",
  ),
  row(
    "kuhn-fc-10030-d",
    "Kuhn",
    "FC 10030 D",
    [...mow],
    ft(31, 2),
    "Triple working width 31 ft 2 in to 32 ft 6 in. Finger conditioner. Set to the narrow end.",
  ),
  row(
    "kuhn-fc-10030-r",
    "Kuhn",
    "FC 10030 R",
    [...mow],
    ft(31, 2),
    "Triple working width 31 ft 2 in to 32 ft 6 in. Rubber rolls. Set to the narrow end.",
  ),

  // Vermeer trailed disc mowers. 2018 mower literature.
  row("vermeer-tm850", "Vermeer", "TM850", [...mow], 10.5, "Cutting width 10.5 ft (3.2 m)."),
  row("vermeer-tm1200", "Vermeer", "TM1200", [...mow], 15.5, "Cutting width 15.5 ft (4.7 m)."),
  row("vermeer-tm1210", "Vermeer", "TM1210", [...mow], 17.7, "Cutting width 17.7 ft (5.4 m)."),
  row("vermeer-tm1410", "Vermeer", "TM1410", [...mow], 20.8, "Cutting width 20.8 ft (6.3 m)."),

  // Tedders.
  row(
    "mf-25",
    "Massey Ferguson",
    "25 side-delivery",
    ["ted", "rake"],
    8,
    "8 ft side-delivery basket. Parts book calls it an 8-foot side-delivery rake, and it is often used to ted. Machines before serial 419009907 are the older steel-tooth version. The swath can be wider than the basket, so nudge + or − if your pass is.",
    true,
  ),
  row("nh-proted-3417", "New Holland", "ProTed 3417", [...ted], ft(17, 1), "Tedding width 17 ft 1 in (5.20 m)."),
  row("nh-proted-3625", "New Holland", "ProTed 3625", [...ted], ft(24, 11), "Tedding width 24 ft 11 in (7.60 m)."),
  row("nh-proted-3836", "New Holland", "ProTed 3836", [...ted], ft(36, 1), "Tedding width 36 ft 1 in (11.0 m)."),
  row("kuhn-gf-222-t", "Kuhn", "GF 222 T", [...ted], ft(8, 6), "DIN working width 8 ft 6 in (2.6 m)."),
  row("kuhn-gf-422", "Kuhn", "GF 422", [...ted], ft(13, 9), "DIN working width 13 ft 9 in (4.20 m)."),
  row("kuhn-gf-502", "Kuhn", "GF 502", [...ted], ft(16, 5), "DIN working width 16 ft 5 in (5.0 m)."),
  row("kuhn-gf-502-tha", "Kuhn", "GF 502 THA", [...ted], ft(16, 5), "DIN working width 16 ft 5 in (5.0 m)."),
  row("kuhn-gf-5202-tha", "Kuhn", "GF 5202 THA", [...ted], ft(17, 1), "DIN working width 17 ft 1 in (5.2 m)."),
  row("kuhn-gf-582", "Kuhn", "GF 582", [...ted], ft(18, 8), "DIN working width 18 ft 8 in (5.75 m)."),
  row("kuhn-gf-5902", "Kuhn", "GF 5902", [...ted], ft(19, 4), "DIN working width 19 ft 4 in (5.90 m)."),
  row("kuhn-gf-642", "Kuhn", "GF 642", [...ted], 21, "DIN working width 21 ft (6.40 m)."),
  row("kuhn-gf-6502", "Kuhn", "GF 6502", [...ted], ft(21, 4), "DIN working width 21 ft 4 in (6.5 m) on the North American brochure."),
  row("kuhn-gf-7802", "Kuhn", "GF 7802", [...ted], ft(25, 7), "DIN working width 25 ft 7 in (7.8 m) on the North American brochure."),
  row("kuhn-gf-7802-tha", "Kuhn", "GF 7802 THA", [...ted], ft(25, 7), "DIN working width 25 ft 7 in (7.8 m)."),
  row("kuhn-gf-7802-t-gii", "Kuhn", "GF 7802 T GII", [...ted], ft(25, 7), "DIN working width 25 ft 7 in (7.8 m)."),
  row("kuhn-gf-7902", "Kuhn", "GF 7902", [...ted], ft(25, 7), "DIN working width 25 ft 7 in (7.8 m)."),
  row("kuhn-gf-7902-t-gii", "Kuhn", "GF 7902 T GII", [...ted], ft(25, 7), "DIN working width 25 ft 7 in (7.8 m)."),
  row("kuhn-gf-8712", "Kuhn", "GF 8712", [...ted], ft(28, 6), "DIN working width 28 ft 6 in (8.7 m)."),
  row("kuhn-gf-8712-t", "Kuhn", "GF 8712 T", [...ted], ft(28, 6), "DIN working width 28 ft 6 in (8.7 m)."),
  row("kuhn-gf-10812", "Kuhn", "GF 10812", [...ted], ft(35, 5), "DIN working width 35 ft 5 in (10.8 m)."),
  row("kuhn-gf-10812-t", "Kuhn", "GF 10812 T", [...ted], ft(35, 5), "DIN working width 35 ft 5 in (10.8 m)."),
  row("kuhn-gf-13012", "Kuhn", "GF 13012", [...ted], ft(42, 8), "DIN working width 42 ft 8 in (13 m)."),
  row("kuhn-gf-17012", "Kuhn", "GF 17012", [...ted], ft(56, 5), "DIN working width 56 ft 5 in (17.2 m)."),

  // Massey Ferguson rotary tedders. Feet from the older North American brochure where it prints them.
  row("mf-td1620t", "Massey Ferguson", "TD1620T", [...ted], 8.2, "Working width 8.2 ft (2.5 m) on the older North American tedder brochure."),
  row("mf-td252tr", "Massey Ferguson", "TD252TR", [...ted], 8.2, "Working width 8.2 ft (2.5 m) on the older North American tedder brochure."),
  row("mf-td1635", "Massey Ferguson", "TD1635", [...ted], 16.2, "Brochure working width 16.2 ft (5.0 m)."),
  row("mf-td1648", "Massey Ferguson", "TD1648", [...ted], 25.3, "Working width 25.3 ft (7.7 m)."),
  row("mf-td1658", "Massey Ferguson", "TD1658", [...ted], 25.3, "Working width 25.3 ft (7.7 m)."),
  row("mf-td404-dn", "Massey Ferguson", "TD 404 DN", [...ted], meters(4), "Published working width 4 m."),
  row("mf-td434-dn", "Massey Ferguson", "TD 434 DN", [...ted], meters(4.3), "Published working width 4.3 m."),
  row("mf-td454-dn", "Massey Ferguson", "TD 454 DN", [...ted], meters(4.5), "Published working width 4.50 m."),
  row("mf-td524-dn", "Massey Ferguson", "TD 524 DN", [...ted], ft(17, 1), "Working width 17 ft 1 in (5.2 m)."),
  row("mf-td524-tr-hydro", "Massey Ferguson", "TD 524 TR-Hydro", [...ted], ft(17, 1), "Working width 17 ft 1 in (5.2 m)."),
  row("mf-td576-dn", "Massey Ferguson", "TD 576 DN", [...ted], meters(5.7), "Published working width 5.7 m."),
  row("mf-td676-dn", "Massey Ferguson", "TD 676 DN", [...ted], ft(21, 8), "Working width 21 ft 8 in (6.6 m)."),
  row("mf-td776-dn", "Massey Ferguson", "TD 776 DN", [...ted], ft(25, 3), "Working width 25 ft 3 in (7.7 m)."),
  row("mf-td776-trc", "Massey Ferguson", "TD 776 TRC", [...ted], ft(25, 3), "Working width 25 ft 3 in (7.7 m)."),
  row("mf-td776-x-dn", "Massey Ferguson", "TD 776 X DN", [...ted], meters(7.7), "Published working width 7.7 m."),
  row("mf-td868-dn", "Massey Ferguson", "TD 868 DN", [...ted], meters(8.6), "Published working width 8.60 m."),
  row("mf-td868-trc", "Massey Ferguson", "TD 868 TRC", [...ted], meters(8.6), "Published working width 8.6 m."),
  row("mf-td1008-trc", "Massey Ferguson", "TD 1008 TRC", [...ted], ft(33, 6), "Working width 33 ft 6 in (10.2 m)."),
  row("mf-td1008-tr-hydro", "Massey Ferguson", "TD 1008 TR-Hydro", [...ted], ft(33, 6), "Working width 33 ft 6 in (10.2 m)."),
  row("mf-td1028-x-trc", "Massey Ferguson", "TD 1028 X TRC", [...ted], meters(10.2), "Published working width 10.2 m."),
  row("mf-td1110-dn", "Massey Ferguson", "TD 1110 DN", [...ted], meters(10.7), "Published working width 10.70 m."),
  row("mf-td1310-trc", "Massey Ferguson", "TD 1310 TRC", [...ted], ft(41, 8), "Working width 41 ft 8 in (12.7 m)."),
  row("mf-td1310-tr-hydro", "Massey Ferguson", "TD 1310 TR-Hydro", [...ted], ft(41, 8), "Working width 41 ft 8 in (12.7 m)."),
  row("mf-td1310-x-trc", "Massey Ferguson", "TD 1310 X TRC", [...ted], meters(12.5), "Published working width 12.5 m."),

  // Rakes. A published range is stored at the narrow end.
  row("mf-rk361-dn", "Massey Ferguson", "RK 361 DN", [...rake], ft(11, 6), "Working width 11 ft 6 in (3.6 m). Right-hand 3-point."),
  row("mf-rk341-dn", "Massey Ferguson", "RK 341 DN", [...rake], meters(3.4), "Published working width 3.40 m."),
  row("mf-rk381-dn", "Massey Ferguson", "RK 381 DN", [...rake], meters(3.8), "Published working width 3.80 m."),
  row("mf-rk391-dn", "Massey Ferguson", "RK 391 DN", [...rake], meters(3.85), "Published working width 3.85 m."),
  row("mf-rk421-dn", "Massey Ferguson", "RK 421 DN", [...rake], meters(4.2), "Published working width 4.20 m."),
  row("mf-rk451-tr", "Massey Ferguson", "RK 451 TR", [...rake], ft(14, 8), "Working width 14 ft 8 in (4.5 m). Drawbar."),
  row(
    "mf-rk662-sd-trc",
    "Massey Ferguson",
    "RK 662 SD-TRC",
    [...rake],
    19,
    "North American sheet 19 ft to 21 ft 6 in (5.8–6.6 m). Set to 19 ft.",
  ),
  row(
    "mf-rk662-trc",
    "Massey Ferguson",
    "RK 662 TRC",
    [...rake],
    19,
    "North American sheet 19 ft to 21 ft 7 in. Set to 19 ft.",
  ),
  row(
    "mf-rk672-sd-trc",
    "Massey Ferguson",
    "RK 672 SD-TRC",
    [...rake],
    meters(5.8),
    "Published working width 5.80–6.70 m. Set to 5.80 m.",
  ),
  row(
    "mf-rk702-tr-sdx",
    "Massey Ferguson",
    "RK 702 TR-SDX",
    [...rake],
    meters(6.3),
    "Published working width 6.30–7.00 m. Set to 6.30 m.",
  ),
  row(
    "mf-rk772-sd-trc",
    "Massey Ferguson",
    "RK 772 SD-TRC",
    [...rake],
    ft(21, 7),
    "North American sheet 21 ft 7 in to 25 ft 3 in (6.6–7.7 m). Set to 21 ft 7 in.",
  ),
  row(
    "mf-rk762-trc-g2",
    "Massey Ferguson",
    "RK 762 TRC G2",
    [...rake],
    ft(22, 8),
    "North American sheet 22 ft 8 in to 24 ft 11 in (6.9–7.6 m). Set to 22 ft 8 in.",
  ),
  row(
    "mf-rk842-sd-trc-pro",
    "Massey Ferguson",
    "RK 842 SD-TRC PRO",
    [...rake],
    ft(25, 6),
    "North American sheet 25 ft 6 in to 27 ft 6 in (7.8–8.4 m). Set to 25 ft 6 in.",
  ),
  row(
    "mf-rk862-trc-g2",
    "Massey Ferguson",
    "RK 862 TRC G2",
    [...rake],
    ft(24, 11),
    "North American sheet 24 ft 11 in to 28 ft 2 in (7.6–8.6 m). Set to 24 ft 11 in.",
  ),
  row(
    "mf-rk922-trc",
    "Massey Ferguson",
    "RK 922 TRC G2 / PRO",
    [...rake],
    ft(26, 3),
    "North American sheet 26 ft 3 in to 30 ft 2 in (8–9.2 m). Set to 26 ft 3 in.",
  ),
  row("mf-rk802-trc", "Massey Ferguson", "RK 802 TRC / PRO", [...rake], meters(8), "Published working width 8.00 m."),
  row("mf-rk1002-trc", "Massey Ferguson", "RK 1002 TRC / PRO", [...rake], meters(10), "Published working width 10.00 m."),
  row("mf-rk1254-trc", "Massey Ferguson", "RK 1254 TRC", [...rake], meters(12.5), "Published working width 12.50 m."),
  row("mf-rk1808v", "Massey Ferguson", "RK 1808V", [...rake], 16.5, "Wheel rake 16.5–17.5 ft. Set to 16.5 ft."),
  row("mf-rk2110v", "Massey Ferguson", "RK 2110V", [...rake], 18.5, "Wheel rake 18.5–21 ft. Set to 18.5 ft."),
  row("mf-rk2412v", "Massey Ferguson", "RK 2412V", [...rake], 21, "Wheel rake 21–24 ft. Set to 21 ft."),

  row(
    "kuhn-ga-3200-gt",
    "Kuhn",
    "GA 3200 GT",
    [...rake],
    ft(10, 6),
    "Working width 10 ft 6 in (3.2 m) on a Kuhn dealer specification table.",
  ),
  row(
    "kuhn-ga-4221-gth",
    "Kuhn",
    "GA 4221 GTH",
    [...rake],
    ft(13, 5),
    "Working width 13 ft 5 in (4.1 m) on a Kuhn dealer specification table.",
  ),
  row(
    "kuhn-ga-4731-t",
    "Kuhn",
    "GA 4731 T",
    [...rake],
    ft(15, 3),
    "Working width 15 ft 3 in (4.6 m) on a Kuhn dealer specification table.",
  ),
  row(
    "kuhn-ga-5031-t",
    "Kuhn",
    "GA 5031 T",
    [...rake],
    ft(16, 4),
    "Working width 16 ft 4 in (5.0 m) on a Kuhn dealer specification table.",
  ),
  row(
    "kuhn-ga-6002",
    "Kuhn",
    "GA 6002",
    [...rake],
    ft(11, 6),
    "One swath 11 ft 6 in to 19 ft, working width includes the windrow. Two swaths 17 ft 9 in. Set to 11 ft 6 in.",
  ),
  row(
    "kuhn-ga-6501",
    "Kuhn",
    "GA 6501",
    [...rake],
    21,
    "Brochure maximum working width 21 ft (6.4 m), center delivery. Use − if you rake narrower.",
  ),
  row(
    "kuhn-ga-6632",
    "Kuhn",
    "GA 6632",
    [...rake],
    ft(11, 8),
    "One swath 11 ft 8 in to 21 ft 2 in. Two swaths 21 ft 4 in. Set to 11 ft 8 in.",
  ),
  row(
    "kuhn-ga-6930",
    "Kuhn",
    "GA 6930",
    [...rake],
    ft(20, 8),
    "One swath 20 ft 8 in, working width includes the windrow. Two swaths 22 ft 4 in. Clean swept width 16 ft 2 in.",
  ),
  row(
    "kuhn-ga-7501",
    "Kuhn",
    "GA 7501+",
    [...rake],
    ft(24, 3),
    "Brochure maximum working width 24 ft 3 in (7.4 m), center delivery. Use − if you rake narrower.",
  ),
  row(
    "kuhn-ga-7530",
    "Kuhn",
    "GA 7530",
    [...rake],
    ft(22, 7),
    "One swath 22 ft 7 in. Two swaths 24 ft 3 in. Clean swept width 18 ft 4 in.",
  ),
  row(
    "kuhn-ga-7932",
    "Kuhn",
    "GA 7932",
    [...rake],
    ft(13, 3),
    "One swath 13 ft 3 in to 24 ft 5 in. Two swaths 25 ft 1 in. Set to 13 ft 3 in.",
  ),
  row(
    "kuhn-ga-8030",
    "Kuhn",
    "GA 8030",
    [...rake],
    ft(23, 11),
    "One swath 23 ft 11 in. Two swaths 27 ft 3 in. Clean swept width 19 ft 6 in.",
  ),
  row("kuhn-ga-8131", "Kuhn", "GA 8131", [...rake], ft(26, 3), "Brochure maximum working width 26 ft 3 in (8.0 m), center delivery."),
  row(
    "kuhn-ga-8830",
    "Kuhn",
    "GA 8830",
    [...rake],
    ft(25, 6),
    "One swath 25 ft 6 in. Two swaths 28 ft 10 in. Clean swept width 20 ft 8 in.",
  ),
  row(
    "kuhn-ga-9032",
    "Kuhn",
    "GA 9032",
    [...rake],
    ft(15, 3),
    "One swath 15 ft 3 in to 28 ft 3 in. Two swaths 28 ft 10 in. Set to 15 ft 3 in.",
  ),

  row("hs-ar2208", "H&S", "AR2208 8-wheel", [...rake], ft(16, 6), "Raking width 16 ft 6 in to 17 ft 8 in. Set to 16 ft 6 in."),
  row("hs-ar2210", "H&S", "AR2210 10-wheel", [...rake], ft(18, 5), "Raking width 18 ft 5 in to 21 ft. Set to 18 ft 5 in."),
  row("hs-ar2212", "H&S", "AR2212 12-wheel", [...rake], 21, "Raking width 21 ft to 24 ft 4 in. Set to 21 ft."),
  row("hs-ar3210", "H&S", "AR3210 10-wheel", [...rake], ft(18, 5), "Raking width 18 ft 5 in to 21 ft. Set to 18 ft 5 in."),
  row("hs-ar3212", "H&S", "AR3212 12-wheel", [...rake], 21, "Raking width 21 ft to 24 ft 4 in. Set to 21 ft."),
  row("hs-4112", "H&S", "4112 12-wheel hi-capacity", [...rake], 24, "Hydraulic setup up to 24 ft. Use − if you rake narrower."),
  row("hs-4114", "H&S", "4114 14-wheel hi-capacity", [...rake], 28, "Hydraulic setup up to 28 ft. Use − if you rake narrower."),
  row("hs-4116", "H&S", "4116 16-wheel hi-capacity", [...rake], 32, "Hydraulic setup up to 32 ft. Use − if you rake narrower."),
  row("hs-hc5114", "H&S", "HC5114 14-wheel", [...rake], 28, "Hydraulic raking width up to 28 ft. Use − if you rake narrower."),
  row("hs-ff6116", "H&S", "FF6116 16-wheel", [...rake], 32, "Maximum raking width 32 ft. Use − if you rake narrower."),
  row("hs-ff6118", "H&S", "FF6118 18-wheel", [...rake], ft(35, 6), "Maximum raking width 35 ft 6 in. Use − if you rake narrower."),
  row("hs-ff6120", "H&S", "FF6120 20-wheel", [...rake], ft(38, 6), "Maximum raking width 38 ft 6 in. Use − if you rake narrower."),

  row("vermeer-r2300", "Vermeer", "R2300 twin rake", [...rake], 18, "Raking width 18–23 ft. Set to 18 ft."),
  row("vermeer-r2800", "Vermeer", "R2800 twin rake", [...rake], 19, "Raking width 19–28 ft. Set to 19 ft."),

  // Balers. Pickup width, not the bale chamber.
  row(
    "nh-br7060-supersweep",
    "New Holland",
    "BR7060 Super Sweep",
    [...bale],
    inch(45),
    "Standard BR7060 Super Sweep pickup. Tine-to-tine 45 in. Flare-to-flare 53 in. Overall pickup 60 in. CNH BR7000 spec sheet.",
    true,
  ),
  row(
    "nh-br7060-wide",
    "New Holland",
    "BR7060 wide pickup",
    [...bale],
    inch(60),
    "Wide pickup on the BR7060 and Silage Special columns. Tine-to-tine 60 in. Flare-to-flare 69 in. Overall 77 in.",
    true,
  ),
  row(
    "nh-br7060-xtrasweep",
    "New Holland",
    "BR7060 XtraSweep 71 in",
    [...bale],
    inch(71),
    "XtraSweep 1.8 m. Tine-to-tine 71 in. Flare-to-flare 79 in. Overall 84 in. 112 tines.",
    true,
  ),
  row(
    "nh-br7060-cropcutter",
    "New Holland",
    "BR7060 CropCutter XtraSweep",
    [...bale],
    inch(82),
    "CropCutter column, XtraSweep 2.07 m. Tine-to-tine 82 in. Flare-to-flare 90 in. Overall 94 in. 128 tines.",
    true,
  ),
  row(
    "nh-br7050-supersweep",
    "New Holland",
    "BR7050 Super Sweep",
    [...bale],
    inch(45),
    "Super Sweep on the BR7050 columns. Tine-to-tine 45 in. Flare-to-flare 53 in. Overall 60 in.",
  ),
  row(
    "nh-br7060-eu-fork",
    "New Holland",
    "BR7060 Europe fork feeder",
    [...bale],
    meters(2),
    "European brochure DIN 11220 pickup 2.0 m with the fork feeder. This is not the North American tine-to-tine width.",
  ),
  row(
    "nh-br7060-eu-rotor",
    "New Holland",
    "BR7060 Europe rotor",
    [...bale],
    meters(2.3),
    "European brochure DIN 11220 pickup 2.3 m with the rotor or CropCutter. This is not the North American tine-to-tine width.",
  ),
  row(
    "nh-br7070-eu-fork",
    "New Holland",
    "BR7070 Europe fork feeder",
    [...bale],
    meters(2),
    "European brochure DIN 11220 pickup 2.0 m.",
  ),
  row(
    "nh-br7070-eu-rotor",
    "New Holland",
    "BR7070 Europe rotor",
    [...bale],
    meters(2.3),
    "European brochure DIN 11220 pickup 2.3 m.",
  ),

  row(
    "jd-467-regular",
    "John Deere",
    "467 regular pickup",
    [...bale],
    inch(44.2),
    "Between outer teeth 44.2 in. Inside 45.9 in. Flare 55.5 in. Operator manual for the 467 and 567.",
  ),
  row(
    "jd-467-megatooth",
    "John Deere",
    "467 MegaTooth pickup",
    [...bale],
    inch(44.2),
    "Between outer teeth 44.2 in. Inside 45.9 in. Flare 55.5 in.",
  ),
  row(
    "jd-467-megawide",
    "John Deere",
    "467 MegaWide pickup",
    [...bale],
    inch(59.8),
    "Between outer teeth 59.8 in. Inside 61.4 in. Flare 71 in.",
  ),
  row(
    "jd-567-regular",
    "John Deere",
    "567 regular pickup",
    [...bale],
    inch(59.8),
    "Between outer teeth 59.8 in. Inside 61.4 in. Flare 71 in. Operator manual for the 467 and 567.",
  ),
  row(
    "jd-560m-regular",
    "John Deere",
    "560M regular pickup",
    [...bale],
    inch(62),
    "Inside width 62 in. Flare 71 in. The spec does not list a separate tine-to-tine width. 96 teeth at 2.6 in spacing.",
  ),
  row(
    "jd-560m-megawide-plus",
    "John Deere",
    "560M MegaWide Plus",
    [...bale],
    inch(77),
    "Inside width 77 in. Flare 87 in. Tine-to-tine is not listed separately.",
  ),
  row(
    "jd-561m-regular",
    "John Deere",
    "561M regular pickup",
    [...bale],
    inch(62),
    "Inside width 62 in. Flare 71 in. The spec does not list a separate tine-to-tine width.",
  ),
  row(
    "jd-561m-megawide-plus",
    "John Deere",
    "561M MegaWide Plus",
    [...bale],
    inch(77),
    "Inside width 77 in. Flare 87 in. Tine-to-tine is not listed separately.",
  ),

  row(
    "vermeer-504r",
    "Vermeer",
    "504R",
    [...bale],
    inch(60),
    "Tooth-to-tooth 60 in on the Classic, Signature, and Premium pickups.",
  ),
  row(
    "vermeer-604s",
    "Vermeer",
    "604S",
    [...bale],
    inch(69),
    "Tooth-to-tooth 69 in. Outside flare 82 in. Rancher, Signature, and Premium share this pickup.",
  ),

  // Plows store bottoms times the narrow published cut. Use + for a wider setting.
  row(
    "jd-3710-6",
    "John Deere",
    "3710 6-bottom",
    ["plow"],
    ft(7),
    "Drawn on-land 3710. Deere lists 6 bottoms and an on-land cut of 14 to 22 in. Stored as 6 × 14 in. 16 in and 18 in bottoms are also offered.",
  ),
  row(
    "jd-3710-7",
    "John Deere",
    "3710 7-bottom",
    ["plow"],
    ft(0, 98),
    "Drawn on-land 3710. Deere lists 7 bottoms and an on-land cut of 14 to 22 in. Stored as 7 × 14 in.",
  ),
  row(
    "jd-3710-8",
    "John Deere",
    "3710 8-bottom",
    ["plow"],
    ft(0, 112),
    "Drawn on-land 3710. Deere lists 8 bottoms and an on-land cut of 14 to 22 in. Stored as 8 × 14 in.",
  ),

  row(
    "jd-637-29",
    "John Deere",
    "637 disk 29 ft 3 in",
    ["till"],
    ft(29, 3),
    "Operator manual OMN300481 lists an 8.9 m (29 ft 3 in) folding width among the 637 configurations.",
  ),
  row(
    "ci-335vt-22",
    "Case IH",
    "True-Tandem 335 VT 22",
    ["till"],
    ft(22, 2),
    "Case IH brochure tillage width 22 ft 2 in (6.8 m) for the 22 ft model.",
  ),
  row(
    "ci-335vt-34",
    "Case IH",
    "True-Tandem 335 VT 34",
    ["till"],
    ft(34, 1),
    "Case IH brochure tillage width 34 ft 1 in (10.4 m) for the 34 ft model.",
  ),
  row(
    "jd-2210-40",
    "John Deere",
    "2210 Level-lift 40 ft",
    ["till"],
    40.1,
    "Published minimum working width 40.10 ft on the 2210 Level-lift 40.1 ft field cultivator.",
  ),
  row(
    "ci-tm255",
    "Case IH",
    "Tiger-Mate 255",
    ["till"],
    ft(22, 2),
    "Case IH field-cultivator page lists the family from 22 ft 2 in to 60 ft 2 in. Set to the narrow end. Use + for your size.",
  ),
  row(
    "ci-465",
    "Case IH",
    "Speed-Tiller 465",
    ["till"],
    5.7,
    "Case IH lists rigid mounted widths from 5.7 ft to 18 ft. Set to the narrow end.",
  ),
  row(
    "ci-475",
    "Case IH",
    "Speed-Tiller 475",
    ["till"],
    13,
    "Case IH lists trailing widths from 13 ft to 41 ft. Set to the narrow end.",
  ),
  row(
    "ci-ft600",
    "Case IH",
    "Flex-Till 600",
    ["till"],
    ft(26, 3),
    "Case IH chisel-plow page lists working widths from 26 ft 3 in to 62 ft. Set to the narrow end. Shank spacing is 9 or 12 in.",
  ),

  row("jd-1590-10", "John Deere", "1590 10 ft", ["seed"], 10, "No-till drill working width 10 ft. Deere also offers 15 and 20 ft."),
  row("jd-1590-15", "John Deere", "1590 15 ft", ["seed"], 15, "No-till drill working width 15 ft. Opener spacing 7.5, 15, or 20 in."),
  row("jd-1590-20", "John Deere", "1590 20 ft", ["seed"], 20, "No-till drill working width 20 ft. Opener spacing 7.5, 15, or 20 in."),
  row(
    "jd-1765-8",
    "John Deere",
    "1765 8-row 30",
    ["seed"],
    20,
    "Dealer spec lists the 1765 in 8- and 12-row, 30 in spacing. Width is 8 × 30 in.",
  ),
  row(
    "jd-1775nt-12",
    "John Deere",
    "1775NT 12-row 30",
    ["seed"],
    30,
    "Dealer spec: 12 rows at 30 in. Width is 12 × 30 in.",
  ),
  row(
    "jd-1775nt-16",
    "John Deere",
    "1775NT 16-row 30",
    ["seed"],
    40,
    "Dealer spec: 16 rows at 30 in. Width is 16 × 30 in.",
  ),
  row(
    "ci-1245-12",
    "Case IH",
    "1245 12-row 30",
    ["seed"],
    30,
    "Case IH lists the 1245 in 12- or 16-row, 30 in spacing. Width is 12 × 30 in.",
  ),
  row(
    "ci-1245-16",
    "Case IH",
    "1245 16-row 30",
    ["seed"],
    40,
    "Case IH lists the 1245 in 12- or 16-row, 30 in spacing. Width is 16 × 30 in.",
  ),

  row(
    "jd-630fd",
    "John Deere",
    "630FD",
    ["harvest"],
    meters(9.15),
    "Brochure cutting width 9.15 m on the 30 ft HydraFlex draper.",
  ),
  row(
    "jd-635fd",
    "John Deere",
    "635FD",
    ["harvest"],
    meters(10.7),
    "Brochure cutting width 10.70 m on the 35 ft HydraFlex draper.",
  ),
  row(
    "jd-640fd",
    "John Deere",
    "640FD",
    ["harvest"],
    meters(12.2),
    "Brochure cutting width 12.20 m on the 40 ft HydraFlex draper.",
  ),
  row("ci-3020-20", "Case IH", "3020 20 ft", ["harvest"], 20, "Case IH header sheet cutting width 20 ft (6.1 m) on the 3020 TerraFlex."),
  row("ci-3020-25", "Case IH", "3020 25 ft", ["harvest"], 25, "Case IH header sheet cutting width 25 ft (7.62 m) on the 3020 TerraFlex."),
  row("ci-3020-30", "Case IH", "3020 30 ft", ["harvest"], 30, "Case IH header sheet cutting width 30 ft (9.14 m) on the 3020 TerraFlex."),
  row("ci-3020-35", "Case IH", "3020 35 ft", ["harvest"], 35, "Case IH header sheet cutting width 35 ft (10.6 m) on the 3020 TerraFlex."),
  row(
    "macdon-fd235",
    "MacDon",
    "FD235",
    ["harvest"],
    35,
    "Case IH header sheet lists the FD2 FlexDraper FD235 cutting width as 35 ft (10.6 m).",
  ),
  row(
    "macdon-fd240",
    "MacDon",
    "FD240",
    ["harvest"],
    40,
    "Case IH header sheet lists the FD2 FlexDraper FD240 cutting width as 40 ft (12.2 m).",
  ),
];

export function formatWidth(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const rounded = Math.round(n * 100) / 100;
  const tenth = Math.round(rounded * 10) / 10;
  if (Math.abs(rounded - tenth) < 0.005) return tenth.toFixed(1);
  return rounded.toFixed(2);
}

export function machineById(id: string | null | undefined): Machine | null {
  if (!id) return null;
  return EQUIPMENT.find((machine) => machine.id === id) ?? null;
}

export function machinesFor(job: Job, query: string): Machine[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return EQUIPMENT.filter((machine) => machine.jobs.includes(job))
    .filter((machine) => {
      if (words.length === 0) return true;
      const hay = `${machine.brand} ${machine.model} ${machine.note}`.toLowerCase();
      return words.every((word) => hay.includes(word));
    })
    .sort((a, b) => {
      if (Boolean(a.yours) !== Boolean(b.yours)) return a.yours ? -1 : 1;
      if (a.yours && b.yours) return a.widthFt - b.widthFt || a.model.localeCompare(b.model);
      return a.brand.localeCompare(b.brand) || a.model.localeCompare(b.model);
    });
}

const NOUN: Record<Job, string> = {
  mow: "mower",
  rake: "rake",
  ted: "tedder",
  bale: "baler",
  plow: "plow",
  till: "tiller",
  seed: "seeder",
  harvest: "header",
};

export function jobNoun(job: Job): string {
  return NOUN[job] ?? "implement";
}
