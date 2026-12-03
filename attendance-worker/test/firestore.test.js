import assert from 'node:assert/strict';
import test from 'node:test';

import { decodeValue } from '../src/firestore.js';
import {
  checkedInWithinSchedule,
  findLaboratory,
  hasAssistantAccess,
  hasStudentEnrollment,
  haversineDistanceMeters,
  isLateAt,
  parseScheduleDateTime,
  resolveScheduleScope,
} from '../src/index.js';

test('Firestore values decode integer, timestamp, map, and null fields', () => {
  assert.equal(decodeValue({ integerValue: '5' }), 5);
  assert.equal(decodeValue({ nullValue: null }), null);
  assert.equal(
    decodeValue({ timestampValue: '2026-12-03T04:00:00.000Z' }).toISOString(),
    '2026-12-03T04:00:00.000Z',
  );
  assert.deepEqual(
    decodeValue({
      mapValue: {
        fields: {
          role: { stringValue: 'praktikan' },
          active: { booleanValue: true },
        },
      },
    }),
    { role: 'praktikan', active: true },
  );
});

test('schedule timestamps use WIB and invalid ranges are rejected', () => {
  assert.equal(parseScheduleDateTime('2026-12-03', '10:00'), Date.UTC(2026, 11, 3, 3));
  assert.equal(parseScheduleDateTime('2026-12-03', '25:00'), null);
  assert.equal(
    checkedInWithinSchedule(
      { date: '2026-12-03', startTime: '10:00', endTime: '11:00' },
      Date.UTC(2026, 11, 3, 3, 30),
    ),
    true,
  );
});

test('grace period includes the exact deadline but not time after it', () => {
  const session = {
    startedAt: new Date('2026-12-03T03:00:00.000Z'),
    gracePeriodMinutes: 5,
    fineAmount: 5000,
  };
  assert.equal(isLateAt(new Date('2026-12-03T03:05:00.000Z'), session), false);
  assert.equal(isLateAt(new Date('2026-12-03T03:05:00.001Z'), session), true);
});

test('laboratory matching accepts the schedule room aliases and checks radius distances', () => {
  const labs = [
    { name: 'Lab B', latitude: -7.05, longitude: 110.44, radius: 30 },
    { name: 'Lab Komputer A', latitude: -7.06, longitude: 110.45, radius: 30 },
  ];
  assert.equal(findLaboratory(labs, 'Laboratorium B'), labs[0]);
  assert.equal(findLaboratory(labs, 'Ruang Komputer A'), labs[1]);
  assert.ok(haversineDistanceMeters(
    { latitude: -7.05, longitude: 110.44 },
    { latitude: -7.05, longitude: 110.44 },
  ) < 1);
});

test('Aslab labGroupId schedules authorize praktikan and asprak via labMembers', () => {
  const aslabScope = resolveScheduleScope({ classId: '', labGroupId: 'lg-a2', assistantId: 'aslab-1' });
  assert.deepEqual(aslabScope, { classId: '', labGroupId: 'lg-a2' });

  assert.equal(
    hasStudentEnrollment(aslabScope, null, { role: 'praktikan' }),
    true,
  );
  assert.equal(
    hasStudentEnrollment(aslabScope, null, { role: 'asprak' }),
    false,
  );
  assert.equal(
    hasStudentEnrollment({ classId: 'cls-1', labGroupId: '' }, { id: 'cls-1_u1' }, null),
    true,
  );

  assert.equal(
    hasAssistantAccess({ assistantId: 'aslab-1' }, aslabScope, 'asprak-1', { role: 'asprak' }),
    true,
  );
  assert.equal(
    hasAssistantAccess({ assistantId: 'aslab-1' }, aslabScope, 'asprak-1', { role: 'praktikan' }),
    false,
  );
  assert.equal(
    hasAssistantAccess({ assistantId: 'asprak-1' }, aslabScope, 'asprak-1', null),
    true,
  );
});
