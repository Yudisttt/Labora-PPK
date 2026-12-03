import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Unsubscribe } from 'firebase/firestore';

import { subscribeLabGroups } from '@/services/lab-groups';
import {
  subscribeLabMembers,
  subscribeLabMembersForUser,
} from '@/services/lab-members';
import {
  listenAssistantProfiles,
  listenPraktikanProfiles,
  listenSchedules,
  listenSchedulesForUser,
  syncLabGroupToAssistantClass,
} from '@/services/practicum-data';
import {
  subscribeToAllAttendance,
  subscribeToAttendanceForUser,
  subscribeToSessions,
  checkInWithLocation as writeCheckInWithLocation,
  closeSession as writeCloseSession,
  openSession as writeOpenSession,
} from '@/services/sessions';
import { useAuth } from '@/state/auth-context';
import type {
  AttendanceRecord,
  CheckInLocation,
  CheckInResult,
  LabGroup,
  LabMember,
  Schedule,
  Session,
  User,
} from '@/types';

type AppContextValue = {
  users: User[];
  schedules: Schedule[];
  sessions: Session[];
  attendance: AttendanceRecord[];
  myLabGroups: LabGroup[];
  myLabMemberships: LabMember[];
  labMembers: LabMember[];
  attendanceError: string | null;
  dataSyncError: string | null;
  retryDataSync: () => void;
  currentUser: User | null;
  openSession: (sessionId: string) => Promise<void>;
  closeSession: (sessionId: string) => Promise<void>;
  checkIn: (sessionId: string, userId: string, location: CheckInLocation, attendanceCode?: string) => Promise<CheckInResult>;
  getUser: (userId: string) => User | undefined;
  getSchedule: (scheduleId: string) => Schedule | undefined;
  getScheduleForSession: (sessionId: string) => Schedule | undefined;
  getSessionsForSchedule: (scheduleId: string) => Session[];
  hasCheckedIn: (sessionId: string, userId: string) => boolean;
  isExcused: (sessionId: string, userId: string) => boolean;
  getAttendanceForSession: (sessionId: string) => AttendanceRecord[];
  getAttendanceForUser: (userId: string) => AttendanceRecord[];
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const { currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [labGroups, setLabGroups] = useState<LabGroup[]>([]);
  const [labMembers, setLabMembers] = useState<LabMember[]>([]);
  const [myLabMemberships, setMyLabMemberships] = useState<LabMember[]>([]);
  const [attendanceError, setAttendanceError] = useState<{
    userId: string;
    message: string;
  } | null>(null);
  const [dataSyncError, setDataSyncError] = useState<{
    userId: string;
    message: string;
  } | null>(null);
  const [subscriptionRetryKey, setSubscriptionRetryKey] = useState(0);
  const [dataOwner, setDataOwner] = useState<User | null>(null);
  const dataOwnerUserId = useRef<string | null>(null);
  const profileOwnerUserId = useRef<string | null>(null);
  const attendanceRef = useRef<AttendanceRecord[]>([]);
  const labSyncAttempts = useRef(new Map<string, string>());
  const labSyncInFlight = useRef(new Set<string>());
  const [labSyncRevision, setLabSyncRevision] = useState(0);

  useEffect(() => {
    if (!currentUser) {
      dataOwnerUserId.current = null;
      profileOwnerUserId.current = null;
      attendanceRef.current = [];
      return;
    }

    const user = currentUser;
    const isStaff = user.role !== 'praktikan';
    let active = true;
    const subscriptions: Unsubscribe[] = [];
    const sameOwnerAtStart = dataOwnerUserId.current === user.id;
    if (!sameOwnerAtStart) {
      dataOwnerUserId.current = user.id;
      attendanceRef.current = [];
    }
    let receivedInitialSchedules = false;
    const setConnectionError = (error: Error) => {
      if (!active) return;
      const code = 'code' in error ? String(error.code) : '';
      const text = error.message.toLowerCase();
      if (code.includes('permission-denied')) {
        setDataSyncError({
          userId: user.id,
          message:
            'Akses Firestore ditolak (permission-denied). Pastikan firestore.rules terbaru sudah dipublikasikan di Firebase Console.',
        });
        return;
      }
      const networkFailure = [
        'unavailable', 'network-request-failed', 'deadline-exceeded', 'webchannel-closed', 'network', 'offline',
      ].some((value) => code.includes(value) || text.includes(value));
      if (networkFailure) {
        setDataSyncError({
          userId: user.id,
          message: 'Koneksi internet terganggu. Sebagian data mungkin belum terbaru.',
        });
      }
    };
    const clearConnectionError = () => {
      if (!active) return;
      setDataSyncError((current) => current?.userId === user.id ? null : current);
    };
    const handleError = (error: Error) => {
      if (active) {
        setConnectionError(error);
        console.warn('Gagal memuat data praktikum dari Firebase', error);
      }
    };
    const handleAttendanceError = (error: Error) => {
      if (active) {
        setConnectionError(error);
        const code = 'code' in error ? String(error.code) : '';
        setAttendanceError({ userId: user.id, message: code || error.message });
        console.warn('Gagal memuat data presensi dari Firebase', error);
      }
    };

    function receiveSchedules(nextSchedules: Schedule[]) {
      if (!active) return;

      const sameOwner = dataOwnerUserId.current === user.id;
      dataOwnerUserId.current = user.id;
      setDataOwner(user);

      if (!receivedInitialSchedules) {
        receivedInitialSchedules = true;
        if (!isStaff || profileOwnerUserId.current !== user.id) {
          setUsers([user]);
        }
      }

      setSchedules(nextSchedules);
      clearConnectionError();
      const nextAttendance = sameOwner ? attendanceRef.current : [];
      attendanceRef.current = nextAttendance;
      setAttendance(nextAttendance);
    }

    try {
      subscriptions.push(
  subscribeToSessions((nextSessions) => {
    if (active) {
      setSessions(nextSessions);
      clearConnectionError();
    }
  }, handleError),

  user.role === 'aslab'
    ? () => {}
    : user.role === 'asisten'
    ? subscribeToAllAttendance((nextAttendance) => {
        if (active) {
          clearConnectionError();
          attendanceRef.current = nextAttendance;
          setAttendance(nextAttendance);
          setAttendanceError((current) =>
            current?.userId === user.id ? null : current,
          );
        }
      }, handleAttendanceError)
    : subscribeToAttendanceForUser(user.id, (nextAttendance) => {
        if (active) {
          clearConnectionError();
          attendanceRef.current = nextAttendance;
          setAttendance(nextAttendance);
          setAttendanceError((current) =>
            current?.userId === user.id ? null : current,
          );
        }
      }, handleAttendanceError),

  user.role !== 'praktikan'
    ? listenSchedules(receiveSchedules, handleError)
    : listenSchedulesForUser(user.id, receiveSchedules, handleError, user.identityNumber),
);

      if (isStaff) {
        let praktikanProfiles: User[] = [];
        let assistantProfiles: User[] = [];
        const updateProfiles = () => {
          if (!active) return;
          profileOwnerUserId.current = user.id;
          const uniqueProfiles = new Map(
            [...praktikanProfiles, ...assistantProfiles, user].map(
              (profile) => [profile.id, profile],
            ),
          );
          setUsers([...uniqueProfiles.values()]);
        };

        subscriptions.push(
          listenPraktikanProfiles((profiles) => {
            praktikanProfiles = profiles;
          clearConnectionError();
            updateProfiles();
          }, handleError),
          listenAssistantProfiles((profiles) => {
            assistantProfiles = profiles;
          clearConnectionError();
            updateProfiles();
          }, handleError),
        );
      }

      subscriptions.push(
        subscribeLabGroups((groups) => {
          if (active) setLabGroups(groups);
        }, handleError),
        subscribeLabMembersForUser(
          user.id,
          (members) => {
            if (active) setMyLabMemberships(members);
          },
          handleError,
          user.identityNumber,
        ),
      );

      if (isStaff) {
        subscriptions.push(
          subscribeLabMembers((members) => {
            if (active) setLabMembers(members);
          }, handleError),
        );
      }
    } catch (subscriptionError) {
      handleError(
        subscriptionError instanceof Error
          ? subscriptionError
          : new Error('Tidak dapat memulai pemuatan data Firebase.'),
      );
    }

    return () => {
      active = false;
      subscriptions.forEach((unsubscribe) => unsubscribe());
    };
  }, [currentUser, subscriptionRetryKey]);

  useEffect(() => {
    if (!currentUser || currentUser.role !== 'asisten') return;

    const assignedLabGroupIds = new Set(
      myLabMemberships
        .filter(
          (member) =>
            member.userId === currentUser.id && member.role === 'asprak',
        )
        .map((member) => member.labGroupId),
    );

    labGroups
      .filter((group) => assignedLabGroupIds.has(group.id))
      .forEach((group) => {
        const groupMembers = labMembers.filter(
          (member) =>
            member.labGroupId === group.id && member.role === 'praktikan',
        );
        const praktikanUsersById = new Map(
          users
            .filter((profile) => profile.role === 'praktikan')
            .map((profile) => [profile.id, profile]),
        );
        const praktikanMap = new Map<string, { userId: string; name: string }>();
        groupMembers.forEach((member) => {
          const directProfile = praktikanUsersById.get(member.userId);
          if (directProfile) {
            praktikanMap.set(directProfile.id, {
              userId: directProfile.id,
              name: directProfile.name,
            });
          }
          const memberNim = member.identityNumber.trim().toLocaleUpperCase();
          if (memberNim) {
            praktikanUsersById.forEach((profile) => {
              if (profile.identityNumber.trim().toLocaleUpperCase() === memberNim) {
                praktikanMap.set(profile.id, { userId: profile.id, name: profile.name });
              }
            });
          }
        });
        const praktikan = [...praktikanMap.values()];
        const rosterSignature = praktikan
          .map((member) => member.userId)
          .sort()
          .join(',');
        const signature = [
          group.course,
          group.className,
          group.name,
          rosterSignature,
        ].join('|');
        const syncKey = `${currentUser.id}:${group.id}`;

        if (
          labSyncAttempts.current.get(syncKey) === signature ||
          labSyncInFlight.current.has(syncKey)
        ) {
          return;
        }

        labSyncAttempts.current.set(syncKey, signature);
        labSyncInFlight.current.add(syncKey);

        void syncLabGroupToAssistantClass(group, currentUser.id, praktikan)
          .then(({ errors }) => {
            if (errors.length > 0) {
              setDataSyncError({
                userId: currentUser.id,
                message: `Sinkronisasi lab ${group.name} belum lengkap: ${errors.slice(0, 3).join(' ')}`,
              });
            } else {
              setDataSyncError((current) =>
                current?.userId === currentUser.id &&
                (current.message.startsWith(`Sinkronisasi lab ${group.name}`) ||
                  current.message.startsWith(`Gagal menyinkronkan lab ${group.name}`))
                  ? null
                  : current,
              );
            }
          })
          .catch((error: unknown) => {
            setDataSyncError({
              userId: currentUser.id,
              message: `Gagal menyinkronkan lab ${group.name}: ${
                error instanceof Error ? error.message : 'Kesalahan tidak diketahui.'
              }`,
            });
          })
          .finally(() => {
            labSyncInFlight.current.delete(syncKey);
            setLabSyncRevision((revision) => revision + 1);
          });
      });
  }, [
    currentUser,
    labGroups,
    labMembers,
    labSyncRevision,
    myLabMemberships,
    subscriptionRetryKey,
    users,
  ]);

  const currentUserDataIsLoaded =
    currentUser !== null && dataOwner === currentUser;
  const visibleUsers = useMemo(
    () => {
      if (currentUserDataIsLoaded) return users;
      return currentUser ? [currentUser] : [];
    },
    [currentUser, currentUserDataIsLoaded, users],
  );
  const visibleMyLabMemberships = useMemo(
    () => {
      if (!currentUser) return [];
      const userNim = currentUser.identityNumber.trim().toLocaleUpperCase();
      return myLabMemberships.filter(
        (member) =>
          member.userId === currentUser.id ||
          (userNim.length > 0 &&
            member.identityNumber.trim().toLocaleUpperCase() === userNim),
      );
    },
    [currentUser, myLabMemberships],
  );
  const assignedAsprakLabGroupIds = useMemo(
    () =>
      new Set(
        visibleMyLabMemberships
          .filter((member) => member.role === 'asprak')
          .map((member) => member.labGroupId),
      ),
    [visibleMyLabMemberships],
  );
  const visibleSchedules = useMemo(
    () =>
      currentUserDataIsLoaded
        ? schedules.filter((schedule) =>
            schedule.status !== 'cancelled' &&
            schedule.status !== 'rescheduled' &&
            (currentUser.role !== 'asisten' ||
              schedule.assistantId === currentUser.id ||
              (typeof schedule.labGroupId === 'string' &&
                assignedAsprakLabGroupIds.has(schedule.labGroupId))),
          )
        : [],
    [assignedAsprakLabGroupIds, currentUser, currentUserDataIsLoaded, schedules],
  );
  const visibleSessions = useMemo(() => {
    if (!currentUserDataIsLoaded) return [];

    const scheduleIds = new Set(visibleSchedules.map((schedule) => schedule.id));
    return sessions.filter((session) => scheduleIds.has(session.scheduleId));
  }, [currentUserDataIsLoaded, sessions, visibleSchedules]);
  const visibleAttendance = useMemo(
    () => (currentUserDataIsLoaded ? attendance : []),
    [attendance, currentUserDataIsLoaded],
  );
  const visibleLabMembers = useMemo(
    () => (currentUser && currentUser.role !== 'praktikan' ? labMembers : []),
    [currentUser, labMembers],
  );
  const visibleMyLabGroups = useMemo(() => {
    const groupIds = new Set(
      visibleMyLabMemberships.map((member) => member.labGroupId),
    );
    return labGroups
      .filter((group) => groupIds.has(group.id))
      .sort((a, b) =>
        `${a.course} ${a.className} ${a.name}`.localeCompare(
          `${b.course} ${b.className} ${b.name}`,
        ),
      );
  }, [labGroups, visibleMyLabMemberships]);

  const openSession = useCallback(async (sessionId: string) => {
    await writeOpenSession(sessionId);
  }, []);

  const closeSession = useCallback(async (sessionId: string) => {
    await writeCloseSession(sessionId);
  }, []);
  const retryDataSync = useCallback(() => {
    labSyncAttempts.current.clear();
    setDataSyncError(null);
    setSubscriptionRetryKey((key) => key + 1);
  }, []);

  const checkIn = useCallback(
    async (sessionId: string, userId: string, location: CheckInLocation, attendanceCode?: string): Promise<CheckInResult> => {
      if (!currentUser || currentUser.id !== userId) {
        return { ok: false, reason: 'unauthorized' };
      }

      if (currentUser.role !== 'praktikan') {
        return { ok: false, reason: 'invalid-role' };
      }

      return writeCheckInWithLocation(sessionId, userId, location, attendanceCode);
    },
    [currentUser],
  );

  const value = useMemo<AppContextValue>(() => {
    const getUser = (userId: string) =>
      visibleUsers.find((user) => user.id === userId);
    const getSchedule = (scheduleId: string) =>
      visibleSchedules.find((schedule) => schedule.id === scheduleId);

    return {
      users: visibleUsers,
      schedules: visibleSchedules,
      sessions: visibleSessions,
      attendance: visibleAttendance,
      myLabGroups: visibleMyLabGroups,
      myLabMemberships: visibleMyLabMemberships,
      labMembers: visibleLabMembers,
      attendanceError:
        attendanceError && attendanceError.userId === currentUser?.id
          ? attendanceError.message
          : null,
      dataSyncError:
        dataSyncError && dataSyncError.userId === currentUser?.id
          ? dataSyncError.message
          : null,
      retryDataSync,
      currentUser,
      openSession,
      closeSession,
      checkIn,
      getUser,
      getSchedule,
      getScheduleForSession: (sessionId) => {
        const session = visibleSessions.find((item) => item.id === sessionId);
        return session ? getSchedule(session.scheduleId) : undefined;
      },
      getSessionsForSchedule: (scheduleId) =>
        visibleSessions
          .filter((session) => session.scheduleId === scheduleId)
          .sort((a, b) => {
            const statusPriority = { open: 0, scheduled: 1, closed: 2 };
            const priorityDifference =
              statusPriority[a.status] - statusPriority[b.status];
            if (priorityDifference !== 0) return priorityDifference;
            return (b.openedAt ?? b.closedAt ?? '').localeCompare(
              a.openedAt ?? a.closedAt ?? '',
            );
          }),
      hasCheckedIn: (sessionId, userId) =>
        visibleAttendance.some(
          (record) =>
            record.sessionId === sessionId &&
            record.userId === userId &&
            record.status === 'present',
        ),
      isExcused: (sessionId, userId) =>
        visibleAttendance.some(
          (record) =>
            record.sessionId === sessionId &&
            record.userId === userId &&
            record.status === 'excused',
        ),
      getAttendanceForSession: (sessionId) =>
        visibleAttendance
          .filter((record) => record.sessionId === sessionId)
          .sort((a, b) =>
            (a.checkedInAt ?? a.excusedAt ?? '').localeCompare(
              b.checkedInAt ?? b.excusedAt ?? '',
            ),
          ),
      getAttendanceForUser: (userId) =>
        visibleAttendance
          .filter((record) => record.userId === userId)
          .sort((a, b) =>
            (b.checkedInAt ?? b.excusedAt ?? '').localeCompare(
              a.checkedInAt ?? a.excusedAt ?? '',
            ),
          ),
    };
  }, [
    checkIn,
    closeSession,
    currentUser,
    dataSyncError,
    attendanceError,
    openSession,
    retryDataSync,
    visibleAttendance,
    visibleMyLabGroups,
    visibleMyLabMemberships,
    visibleLabMembers,
    visibleSchedules,
    visibleSessions,
    visibleUsers,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);

  if (!context) {
    throw new Error('useApp harus dipakai di dalam AppProvider');
  }

  return context;
}
