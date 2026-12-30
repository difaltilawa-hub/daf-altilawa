// المرشحات للمستوى الثاني (تحديث 091): طالبة في المستوى الأول، وآخر دورتين حضرتهما وانتهتا بدون أي «نسخ وتسجيل».
// الدورة التي لم تسجل فيها أو انسحبت منها تُتجاوز. وإذا رجعت من المستوى الثاني فدورة الرجوع لا تُحسب أبدًا، والعد من الدورة التي بعدها (تحديث 097). العرض فقط، ولا ينقل أحدًا.
import { sb, fetchAll, getFieldOptions } from './db.js';
import { absentOptions } from './reached.js';
import { isHoliday } from './holidays.js';
import { isUnsetLevel } from './constants.js';

const inChunks = async (ids, get) => { const u = [...new Set(ids)], parts = []; for (let i = 0; i < u.length; i += 100) parts.push(fetchAll(() => get(u.slice(i, i + 100)))); return (await Promise.all(parts)).flat(); };
/** المستوى الأول من اسمه */
export const isFirstLevel = name => /الأول|الاول|أول/.test(name || '') || /(^|\D)[1١](\D|$)/.test(name || '');
/** خيارات القائمة الثانية التي فيها نسخ، مثل «نسخ وتسجيل» */
export const copyOptions = opts => new Set(opts.filter(o => o.field_no === 2 && /نسخ/.test(o.label) && !/بدون|بلا|لا يوجد|ليس|ما عليها/.test(o.label)).map(o => o.id));

/**
 * people: [{ id, path }] و path دورات الطالبة من الأحدث: [{ course_id, level, withdrawn, over, started }]
 * ترجع Map: الطالبة ← { status, courses: [{ id, rec, copy, absent, miss }] } للأقدم ثم الأحدث، لمن هي في المستوى الأول الآن.
 * status: up مرشحة | gap تقييمها ناقص | copy عندها نسخ | few ما أكملت دورتين
 */
export async function loadLevelUp(people, courses, levels) {
  const first = new Set(levels.filter(l => isFirstLevel(l.name) && !isUnsetLevel(l.name)).map(l => l.id)), blank = new Set(levels.filter(l => isUnsetLevel(l.name)).map(l => l.id));
  const cOf = new Map(courses.map(c => [c.id, c])), out = new Map();
  // المستوى الآن = مستواها في آخر دورة لها. مستوى الدورة الجديدة الفارغ لا يغيّر شيئًا
  const pool = people.filter(p => { const known = p.path.find(e => e.level && !blank.has(e.level)); return p.path.length && !p.path[0].withdrawn && known && first.has(known.level); });
  if (!pool.length) return out;
  const ids = pool.map(p => p.id);
  const [opts, changes, evals, groups, syms, sup] = await Promise.all([
    getFieldOptions(),
    inChunks(ids, x => sb.from('level_changes').select('id, student_id, course_id, from_level_id, to_level_id, created_at').in('student_id', x).order('id')),
    inChunks(ids, x => sb.from('teacher_week_evals').select('id, student_id, course_id, week_no, m1_opt1_id, m1_opt2_id, m1_copy, m2_opt1_id, m2_opt2_id, m2_copy').in('student_id', x).order('id')),
    fetchAll(() => sb.from('sup_groups').select('id, course_id, holidays').order('id')),
    fetchAll(() => sb.from('sup_symbols').select('id').eq('meaning', 'absence').order('id')),
    inChunks(ids, x => sb.from('sup_students').select('id, group_id, student_id').in('student_id', x).order('id')),
  ]);
  const absSym = new Set(syms.map(x => x.id)), marks = (await inChunks(sup.map(x => x.id), x => sb.from('sup_marks').select('id, sup_student_id, week_no, day_no, symbol_id').eq('kind', 'lqa').in('sup_student_id', x).order('id'))).filter(m => absSym.has(m.symbol_id));
  const copyOpt = copyOptions(opts), absOpt = absentOptions(opts), key = (s, c) => `${s}|${c}`;
  const downs = changes.filter(x => first.has(x.to_level_id) && x.from_level_id && !first.has(x.from_level_id) && !blank.has(x.from_level_id));
  const back = new Set(downs.map(x => key(x.student_id, x.course_id))), wentUp = new Set(changes.filter(x => first.has(x.from_level_id) && !first.has(x.to_level_id)).map(x => key(x.student_id, x.course_id)));
  // رجوع سُجّل قبل بداية الدورة: حضرتها كلها في المستوى الأول
  const beforeStart = new Set(downs.filter(x => { const d = cOf.get(x.course_id)?.start_date; return d && String(x.created_at).slice(0, 10) <= d; }).map(x => key(x.student_id, x.course_id)));
  const gOf = new Map(groups.map(g => [g.id, g])), supOf = new Map(sup.map(x => [x.id, x])), groupIn = new Map(sup.map(x => [key(x.student_id, gOf.get(x.group_id)?.course_id), gOf.get(x.group_id)]));
  const away = new Set(marks.map(m => { const x = supOf.get(m.sup_student_id); return `${key(x.student_id, gOf.get(x.group_id)?.course_id)}|${m.week_no}|${m.day_no}`; }));
  const evOf = new Map(); for (const e of evals) { const k = key(e.student_id, e.course_id); if (!evOf.has(k)) evOf.set(k, []); evOf.get(k).push(e); }

  const read = (sid, cid) => {
    const k = key(sid, cid), list = evOf.get(k) || [], weeks = Math.max(1, cOf.get(cid)?.weeks_count || 5), G = groupIn.get(k), r = { id: cid, rec: 0, copy: 0, absent: 0, miss: [] };
    for (let w = 1; w <= Math.max(weeks, ...list.map(e => e.week_no)); w++) for (const m of [1, 2]) {
      const at = list.filter(e => e.week_no === w), two = at.map(e => e[`m${m}_opt2_id`]).filter(Boolean);
      if (at.some(e => e[`m${m}_copy`]) || two.some(o => copyOpt.has(o))) r.copy++;
      else if (two.some(o => !absOpt.has(o))) r.rec++;
      else if (w > weeks || (w === weeks && m === 2) || isHoliday(G, w, m)) continue; // آخر لقاء له القائمة الأولى فقط
      else if (away.has(`${k}|${w}|${m}`) || two.length || at.some(e => absOpt.has(e[`m${m}_opt1_id`]))) r.absent++;
      else r.miss.push({ w, m });
    }
    return r;
  };
  for (const p of pool) {
    const done = p.path.filter(e => e.over && !e.withdrawn), two = [];
    // من الأحدث: تقف عند دورة ليست في المستوى الأول، وعند الدورة التي رجعت فيها من المستوى الثاني، وهي لا تُحسب ولو كان باقيها بلا نسخ.
    // تُحسب فقط إذا حضرتها كلها في المستوى الأول: سُجّل الرجوع قبل بدايتها، أو رجعت في الدورة التي قبلها وصُحّح مستواها هنا
    const whole = e => { const k = key(p.id, e.course_id), before = p.path[p.path.indexOf(e) + 1]; return !wentUp.has(k) && (beforeStart.has(k) || (!!before && back.has(key(p.id, before.course_id)) && first.has(before.level))); };
    if (!p.path.some(e => !e.over && back.has(key(p.id, e.course_id)))) for (const e of done) { const b = back.has(key(p.id, e.course_id)); if (!first.has(e.level) || (b && !whole(e))) break; two.push(e); if (two.length === 2 || b) break; }
    const list = two.reverse().map(e => read(p.id, e.course_id)), nowCopy = p.path.some(e => !e.over && !e.withdrawn && read(p.id, e.course_id).copy);
    out.set(p.id, { courses: list, nowCopy, status: nowCopy || list.some(c => c.copy) ? 'copy' : list.length < 2 ? 'few' : list.some(c => c.miss.length || !c.rec) ? 'gap' : 'up' });
  }
  return out;
}
