import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Check, FileText, Lock, Search, X } from 'lucide-react';
import { formatTimestampAr } from '../lib/pdfFichaGenerator';
import {
  buildDefaultTemplateConfig,
  formatShiftLabel,
  getActiveInstitutionShifts,
  LEVEL_METADATA,
} from '../lib/tucumanTemplates';
import { loadInstitutionWorkspace } from '../services/schoolService';
import {
  createEmptyExtendedInfo,
  FIELD_LIMITS,
  type AcademicYear,
  type AppUser,
  type CourseOffering,
  type Enrollment,
  type EnrollmentFormInput,
  type EnrollmentStatus,
  type EnrollmentType,
  type Institution,
  type ParentInfo,
  type Student,
  type StudentFormInput,
  type YesNoUnknown,
} from '../types/school';

interface EnrollmentModalProps {
  open: boolean;
  institution: Institution;
  institutions?: Institution[];
  actor: AppUser;
  defaultYear: number;
  academicYears: AcademicYear[];
  offerings: CourseOffering[];
  students: Student[];
  enrollments: Enrollment[];
  editingEnrollment: Enrollment | null;
  preselectedStudent: Student | null;
  onClose: () => void;
  onPreviewPdf?: (enrollment: Enrollment) => void;
  onCreateNew: (params: {
    academicYear: AcademicYear;
    offering: CourseOffering;
    studentInput: StudentFormInput;
    enrollmentInput: EnrollmentFormInput;
  }) => Promise<void>;
  onReenrollExisting: (params: {
    student: Student;
    updatedStudentInput: StudentFormInput;
    academicYear: AcademicYear;
    offering: CourseOffering;
    enrollmentInput: EnrollmentFormInput;
  }) => Promise<void>;
  onUpdateExisting: (params: {
    existing: Enrollment;
    offering: CourseOffering;
    studentInput: StudentFormInput;
    enrollmentInput: EnrollmentFormInput;
  }) => Promise<void>;
  onTransferInstitution?: (params: {
    enrollment: Enrollment;
    targetInstitution: Institution;
    targetYear: AcademicYear;
    targetOffering: CourseOffering;
  }) => Promise<void>;
}

const EDUCATION_OPTIONS = [
  '',
  'Primaria incompleta',
  'Primaria completa',
  'Secundaria incompleta',
  'Secundaria completa',
  'Terciario / Universitario',
];

const EMPLOYMENT_OPTIONS = [
  '',
  'En relación de dependencia',
  'Cuenta propia',
  'Informal / Changas',
  'Ama de casa',
  'Desocupado/a',
  'Jubilado/a - Pensionado/a',
];

const DISTANCE_OPTIONS = ['', 'Menos de 1 km', '1 a 3 km', '3 a 5 km', '5 a 10 km', 'Más de 10 km'];
const TRANSPORT_OPTIONS = [
  '',
  'A pie',
  'Bicicleta',
  'Moto',
  'Colectivo',
  'Auto familiar',
  'Transporte escolar',
];

function createEmptyStudentForm(defaultLocality: string): StudentFormInput {
  return {
    dni: '',
    lastName: '',
    firstName: '',
    birthDate: '',
    gender: '',
    nationality: 'Argentina',
    address: '',
    locality: defaultLocality || '',
    phone: '',
    email: '',
    guardianName: '',
    guardianRelation: 'Madre',
    guardianDni: '',
    guardianPhone: '',
    guardianAltPhone: '',
    healthInsurance: '',
    medicalNotes: '',
    originSchool: '',
    extendedInfo: createEmptyExtendedInfo(),
  };
}

function studentToForm(s: Student): StudentFormInput {
  const baseExt = createEmptyExtendedInfo();
  const ext = s.extendedInfo;
  return {
    dni: s.dni,
    lastName: s.lastName,
    firstName: s.firstName,
    birthDate: s.birthDate,
    gender: s.gender,
    nationality: s.nationality,
    address: s.address,
    locality: s.locality,
    phone: s.phone,
    email: s.email,
    guardianName: s.guardianName,
    guardianRelation: s.guardianRelation,
    guardianDni: s.guardianDni,
    guardianPhone: s.guardianPhone,
    guardianAltPhone: s.guardianAltPhone,
    healthInsurance: s.healthInsurance,
    medicalNotes: s.medicalNotes,
    originSchool: s.originSchool,
    extendedInfo: ext
      ? {
          ...baseExt,
          ...ext,
          mother: { ...baseExt.mother, ...(ext.mother || {}) },
          father: { ...baseExt.father, ...(ext.father || {}) },
          customValues: { ...(ext.customValues || {}) },
        }
      : baseExt,
  };
}

type ModalTab = 'student' | 'docs_tutor' | 'parents';

const INPUT_CLASS =
  'w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E] dark:focus:border-sky-400';

const COMPACT_INPUT_CLASS =
  'w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E] dark:focus:border-sky-400';

function ParentFormFields({
  title,
  value,
  onChange,
}: {
  title: string;
  value: ParentInfo;
  onChange: (next: ParentInfo) => void;
}) {
  return (
    <div className="space-y-3 border border-slate-200 dark:border-slate-700 rounded-md p-4 bg-slate-50/40 dark:bg-slate-800/30">
      <h4 className="text-xs font-bold text-[#0F3D6E] dark:text-sky-400 uppercase tracking-wide">
        {title}
      </h4>
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-6">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Apellido y Nombre
          </label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.guardianName}
            value={value.fullName}
            onChange={(e) => onChange({ ...value, fullName: e.target.value })}
            className={COMPACT_INPUT_CLASS}
          />
        </div>
        <div className="sm:col-span-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            DNI
          </label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.dni}
            value={value.dni}
            onChange={(e) => onChange({ ...value, dni: e.target.value })}
            className={`${COMPACT_INPUT_CLASS} font-mono`}
          />
        </div>
        <div className="sm:col-span-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Fecha nac.
          </label>
          <input
            type="date"
            value={value.birthDate}
            onChange={(e) => onChange({ ...value, birthDate: e.target.value })}
            className={`${COMPACT_INPUT_CLASS} font-mono`}
          />
        </div>

        <div className="sm:col-span-4">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Teléfono
          </label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.phone}
            value={value.phone}
            onChange={(e) => onChange({ ...value, phone: e.target.value })}
            className={COMPACT_INPUT_CLASS}
          />
        </div>
        <div className="sm:col-span-8">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Domicilio
          </label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.address}
            value={value.address}
            onChange={(e) => onChange({ ...value, address: e.target.value })}
            className={COMPACT_INPUT_CLASS}
          />
        </div>

        <div className="sm:col-span-4">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Escolaridad
          </label>
          <select
            value={value.education}
            onChange={(e) => onChange({ ...value, education: e.target.value })}
            className={COMPACT_INPUT_CLASS}
          >
            {EDUCATION_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt || 'Sin especificar'}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-4">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Ocupación
          </label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.occupation}
            value={value.occupation}
            onChange={(e) => onChange({ ...value, occupation: e.target.value })}
            className={COMPACT_INPUT_CLASS}
          />
        </div>
        <div className="sm:col-span-4">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Situación laboral
          </label>
          <select
            value={value.employmentStatus}
            onChange={(e) => onChange({ ...value, employmentStatus: e.target.value })}
            className={COMPACT_INPUT_CLASS}
          >
            {EMPLOYMENT_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt || 'Sin especificar'}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Planes sociales
          </label>
          <select
            value={value.socialPlan}
            onChange={(e) => onChange({ ...value, socialPlan: e.target.value as YesNoUnknown })}
            className={COMPACT_INPUT_CLASS}
          >
            <option value="">Sin especificar</option>
            <option value="si">Sí</option>
            <option value="no">No</option>
          </select>
        </div>
        <div className="sm:col-span-5">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            ¿Cuál plan social?
          </label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.socialPlanDetail}
            value={value.socialPlanDetail}
            onChange={(e) => onChange({ ...value, socialPlanDetail: e.target.value })}
            placeholder="Ej. Tarjeta Alimentar, Progresar..."
            className={COMPACT_INPUT_CLASS}
          />
        </div>
        <div className="sm:col-span-4">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Asignación Univ. por Hijo (AUH)
          </label>
          <select
            value={value.auh}
            onChange={(e) => onChange({ ...value, auh: e.target.value as YesNoUnknown })}
            className={COMPACT_INPUT_CLASS}
          >
            <option value="">Sin especificar</option>
            <option value="si">Sí</option>
            <option value="no">No</option>
          </select>
        </div>
      </div>
    </div>
  );
}

export function EnrollmentModal({
  open,
  institution,
  institutions = [],
  actor,
  defaultYear,
  academicYears,
  offerings,
  students,
  enrollments,
  editingEnrollment,
  preselectedStudent,
  onClose,
  onPreviewPdf,
  onCreateNew,
  onReenrollExisting,
  onUpdateExisting,
  onTransferInstitution,
}: EnrollmentModalProps) {
  const templateConfig = useMemo(
    () => institution.templateConfig || buildDefaultTemplateConfig(institution.educationLevel),
    [institution]
  );
  const levelMeta =
    LEVEL_METADATA[institution.educationLevel] || LEVEL_METADATA['Educación Secundaria'];

  const [mode, setMode] = useState<'new' | 'reenroll'>('new');
  const [activeTab, setActiveTab] = useState<ModalTab>('student');
  const [targetYearNum, setTargetYearNum] = useState<number>(defaultYear);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [studentQuery, setStudentQuery] = useState('');
  const [studentForm, setStudentForm] = useState<StudentFormInput>(() =>
    createEmptyStudentForm(institution.locality)
  );
  const [enrollmentForm, setEnrollmentForm] = useState<EnrollmentFormInput>({
    offeringId: '',
    shift: '',
    enrollmentType: 'Ingresante',
    status: 'Confirmada',
    enrollmentDate: new Date().toISOString().slice(0, 10),
    docDni: false,
    docBirthCert: false,
    docSchoolCert: false,
    docMedical: false,
    docCuil: false,
    docPhoto: false,
    isRepeater: false,
    observations: '',
  });
  const [selectedCourseKey, setSelectedCourseKey] = useState<string>('');
  const [selectedDivision, setSelectedDivision] = useState<string>('');
  const [selectedShift, setSelectedShift] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Authorized Cross-Institution Transfer State (General Admin only)
  const [showTransferBox, setShowTransferBox] = useState(false);
  const [transferInstId, setTransferInstId] = useState('');
  const [transferYears, setTransferYears] = useState<AcademicYear[]>([]);
  const [transferOfferings, setTransferOfferings] = useState<CourseOffering[]>([]);
  const [transferYearId, setTransferYearId] = useState('');
  const [transferOfferingId, setTransferOfferingId] = useState('');
  const [loadingTransferTarget, setLoadingTransferTarget] = useState(false);
  const [transferring, setTransferring] = useState(false);

  const otherInstitutions = useMemo(
    () => institutions.filter((i) => i.id !== institution.id && i.active),
    [institutions, institution.id]
  );

  const canTransfer =
    Boolean(editingEnrollment) &&
    actor.role === 'ADMINISTRADOR_GENERAL' &&
    otherInstitutions.length > 0 &&
    Boolean(onTransferInstitution);

  const sortedYears = useMemo(
    () => [...academicYears].sort((a, b) => a.year - b.year),
    [academicYears]
  );

  const targetYearDoc = useMemo(
    () => sortedYears.find((y) => y.year === targetYearNum) || null,
    [sortedYears, targetYearNum]
  );

  const activeInstitutionShifts = useMemo(
    () => getActiveInstitutionShifts(institution),
    [institution]
  );

  const makeCourseKey = (courseOrder: number, courseName: string) =>
    `${courseOrder}|${courseName.trim()}`;

  const yearOfferings = useMemo(() => {
    const activeForYear = offerings.filter((o) => o.year === targetYearNum && o.active);
    if (
      editingEnrollment &&
      editingEnrollment.year === targetYearNum &&
      !activeForYear.some((o) => o.id === editingEnrollment.offeringId)
    ) {
      const legacyOff = offerings.find((o) => o.id === editingEnrollment.offeringId);
      if (legacyOff) {
        activeForYear.push(legacyOff);
      }
    }
    return activeForYear.sort((a, b) => {
      if (a.courseOrder !== b.courseOrder) return a.courseOrder - b.courseOrder;
      const divCmp = a.division.localeCompare(b.division, 'es');
      if (divCmp !== 0) return divCmp;
      return formatShiftLabel(a.shift).localeCompare(formatShiftLabel(b.shift), 'es');
    });
  }, [offerings, targetYearNum, editingEnrollment]);

  const distinctCourses = useMemo(() => {
    const map = new Map<string, { key: string; courseOrder: number; courseName: string }>();
    for (const o of yearOfferings) {
      const key = makeCourseKey(o.courseOrder, o.courseName);
      if (!map.has(key)) {
        map.set(key, { key, courseOrder: o.courseOrder, courseName: o.courseName });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.courseOrder !== b.courseOrder
        ? a.courseOrder - b.courseOrder
        : a.courseName.localeCompare(b.courseName, 'es')
    );
  }, [yearOfferings]);

  const distinctDivisions = useMemo(() => {
    const set = new Set<string>();
    for (const o of yearOfferings) {
      if (makeCourseKey(o.courseOrder, o.courseName) === selectedCourseKey) {
        set.add(o.division);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [yearOfferings, selectedCourseKey]);

  const offeringsForCourseAndDivision = useMemo(
    () =>
      yearOfferings.filter(
        (o) =>
          makeCourseKey(o.courseOrder, o.courseName) === selectedCourseKey &&
          o.division === selectedDivision
      ),
    [yearOfferings, selectedCourseKey, selectedDivision]
  );

  const resolvedOffering = useMemo(() => {
    const cleanShift = selectedShift.trim().toLowerCase();
    if (!cleanShift) return null;
    return (
      offeringsForCourseAndDivision.find(
        (o) => (o.shift ?? '').trim().toLowerCase() === cleanShift
      ) || null
    );
  }, [offeringsForCourseAndDivision, selectedShift]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const alreadyEnrolledInTargetYear = useMemo(() => {
    if (editingEnrollment) return false;
    if (mode === 'reenroll' && selectedStudentId) {
      return enrollments.some(
        (e) =>
          e.studentId === selectedStudentId &&
          e.year === targetYearNum &&
          e.status !== 'Baja'
      );
    }
    return false;
  }, [editingEnrollment, mode, selectedStudentId, enrollments, targetYearNum]);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setActiveTab('student');
    setShowTransferBox(false);
    setTransferInstId('');
    setTransferYears([]);
    setTransferOfferings([]);
    setTransferYearId('');
    setTransferOfferingId('');

    if (editingEnrollment) {
      setTargetYearNum(editingEnrollment.year);
      const stu = students.find((s) => s.id === editingEnrollment.studentId);
      setStudentForm(stu ? studentToForm(stu) : createEmptyStudentForm(institution.locality));
      const existingShift = (editingEnrollment.shift ?? '').trim();
      setSelectedCourseKey(makeCourseKey(editingEnrollment.courseOrder, editingEnrollment.courseName));
      setSelectedDivision(editingEnrollment.division || '');
      // Never auto-assign a shift if missing on an existing legacy record
      setSelectedShift(existingShift);
      setEnrollmentForm({
        offeringId: editingEnrollment.offeringId,
        shift: existingShift,
        enrollmentType: editingEnrollment.enrollmentType,
        status: editingEnrollment.status,
        enrollmentDate: editingEnrollment.enrollmentDate,
        docDni: editingEnrollment.docDni,
        docBirthCert: editingEnrollment.docBirthCert,
        docSchoolCert: editingEnrollment.docSchoolCert,
        docMedical: editingEnrollment.docMedical,
        docCuil: Boolean(editingEnrollment.docCuil),
        docPhoto: Boolean(editingEnrollment.docPhoto),
        isRepeater: Boolean(
          editingEnrollment.isRepeater || editingEnrollment.enrollmentType === 'Repitente'
        ),
        observations: editingEnrollment.observations,
      });
      return;
    }

    if (preselectedStudent) {
      setMode('reenroll');
      setSelectedStudentId(preselectedStudent.id);
      setStudentForm(studentToForm(preselectedStudent));
      const stuEnrs = enrollments
        .filter((e) => e.studentId === preselectedStudent.id)
        .sort((a, b) => b.year - a.year);
      const enrolledYearsSet = new Set(stuEnrs.filter((e) => e.status !== 'Baja').map((e) => e.year));
      const latestEnr = stuEnrs[0];
      const suggestedYear =
        sortedYears.find((y) => latestEnr && y.year > latestEnr.year && !enrolledYearsSet.has(y.year))
          ?.year ??
        (!enrolledYearsSet.has(defaultYear)
          ? defaultYear
          : sortedYears.find((y) => !enrolledYearsSet.has(y.year))?.year ?? defaultYear);

      setTargetYearNum(suggestedYear);

      const nextOfferings = offerings
        .filter((o) => o.year === suggestedYear && o.active)
        .sort((a, b) => a.courseOrder - b.courseOrder);
      const maxOrder = nextOfferings.reduce((acc, o) => Math.max(acc, o.courseOrder), 1);
      const suggestedCourseOrder = latestEnr ? Math.min(latestEnr.courseOrder + 1, maxOrder) : 1;
      const latestShift = (latestEnr?.shift ?? '').trim();
      const matchedOff =
        nextOfferings.find(
          (o) =>
            o.courseOrder === suggestedCourseOrder &&
            (!latestEnr || o.division === latestEnr.division) &&
            (!latestShift || o.shift.trim().toLowerCase() === latestShift.toLowerCase())
        ) ||
        nextOfferings.find(
          (o) =>
            o.courseOrder === suggestedCourseOrder &&
            (!latestEnr || o.division === latestEnr.division)
        ) ||
        nextOfferings.find((o) => o.courseOrder === suggestedCourseOrder) ||
        nextOfferings[0];

      setSelectedCourseKey(matchedOff ? makeCourseKey(matchedOff.courseOrder, matchedOff.courseName) : '');
      setSelectedDivision(matchedOff?.division || '');
      // Only carry over the student's prior explicit shift if it is active; never infer one if blank
      const carryShift =
        latestShift &&
        activeInstitutionShifts.some((s) => s.name.trim().toLowerCase() === latestShift.toLowerCase())
          ? latestShift
          : '';
      setSelectedShift(carryShift);

      setEnrollmentForm({
        offeringId: matchedOff && carryShift && matchedOff.shift.trim().toLowerCase() === carryShift.toLowerCase() ? matchedOff.id : '',
        shift: carryShift,
        enrollmentType: 'Reinscripción',
        status: 'Confirmada',
        enrollmentDate: new Date().toISOString().slice(0, 10),
        docDni: true,
        docBirthCert: true,
        docSchoolCert: false,
        docMedical: false,
        docCuil: true,
        docPhoto: false,
        isRepeater: false,
        observations: '',
      });
      return;
    }

    setMode('new');
    setSelectedStudentId('');
    setStudentQuery('');
    setStudentForm(createEmptyStudentForm(institution.locality));
    setTargetYearNum(defaultYear);
    const defaultOffs = offerings
      .filter((o) => o.year === defaultYear && o.active)
      .sort((a, b) => a.courseOrder - b.courseOrder);
    const firstOff = defaultOffs[0];
    setSelectedCourseKey(firstOff ? makeCourseKey(firstOff.courseOrder, firstOff.courseName) : '');
    setSelectedDivision(firstOff?.division || '');
    // Shift must always be selected independently by the user
    setSelectedShift('');
    setEnrollmentForm({
      offeringId: '',
      shift: '',
      enrollmentType: 'Ingresante',
      status: 'Confirmada',
      enrollmentDate: new Date().toISOString().slice(0, 10),
      docDni: false,
      docBirthCert: false,
      docSchoolCert: false,
      docMedical: false,
      docCuil: false,
      docPhoto: false,
      isRepeater: false,
      observations: '',
    });
  }, [
    open,
    editingEnrollment,
    preselectedStudent,
    defaultYear,
    enrollments,
    offerings,
    sortedYears,
    students,
    institution.locality,
    activeInstitutionShifts,
  ]);

  // Keep course/division valid when changing academic year or course (without ever auto-assigning a shift)
  useEffect(() => {
    if (!open) return;
    if (distinctCourses.length === 0) {
      if (selectedCourseKey !== '') setSelectedCourseKey('');
      if (selectedDivision !== '') setSelectedDivision('');
      return;
    }
    if (!distinctCourses.some((c) => c.key === selectedCourseKey)) {
      const nextCourseKey = distinctCourses[0].key;
      setSelectedCourseKey(nextCourseKey);
      const nextDivs = yearOfferings
        .filter((o) => makeCourseKey(o.courseOrder, o.courseName) === nextCourseKey)
        .map((o) => o.division);
      setSelectedDivision(nextDivs[0] || '');
      return;
    }
    if (distinctDivisions.length > 0 && !distinctDivisions.includes(selectedDivision)) {
      setSelectedDivision(distinctDivisions[0]);
    }
  }, [open, distinctCourses, distinctDivisions, selectedCourseKey, selectedDivision, yearOfferings]);

  // Sync resolved offeringId & shift into enrollmentForm
  useEffect(() => {
    if (!open) return;
    setEnrollmentForm((prev) => {
      const nextOfferingId = resolvedOffering?.id || '';
      const nextShift = selectedShift;
      if (prev.offeringId === nextOfferingId && prev.shift === nextShift) return prev;
      return { ...prev, offeringId: nextOfferingId, shift: nextShift };
    });
  }, [open, resolvedOffering, selectedShift]);

  const matchingStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    return students
      .filter((s) => {
        if (!q) return true;
        return `${s.permanentCode} ${s.dni} ${s.lastName} ${s.firstName}`.toLowerCase().includes(q);
      })
      .slice(0, 8);
  }, [students, studentQuery]);

  if (!open) return null;

  const docLabels =
    templateConfig.requiredDocs && templateConfig.requiredDocs.length >= 6
      ? templateConfig.requiredDocs
      : [
          'Fotocopia de DNI',
          'Partida / Acta de Nacimiento',
          'Certificado de Estudios / Pase',
          'Ficha Médica / Vacunas',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ];

  const docKeys = [
    'docDni',
    'docBirthCert',
    'docSchoolCert',
    'docMedical',
    'docCuil',
    'docPhoto',
  ] as const;

  const handleSelectExistingStudent = (stu: Student) => {
    setSelectedStudentId(stu.id);
    setStudentForm(studentToForm(stu));
    const latest = enrollments
      .filter((e) => e.studentId === stu.id)
      .sort((a, b) => b.year - a.year)[0];
    const maxOrder = yearOfferings.reduce((acc, o) => Math.max(acc, o.courseOrder), 1);
    const nextOrder = latest ? Math.min(latest.courseOrder + 1, maxOrder) : 1;
    const latestShift = (latest?.shift ?? '').trim();
    const matchedOff =
      yearOfferings.find(
        (o) =>
          o.courseOrder === nextOrder &&
          (!latest || o.division === latest.division)
      ) ||
      yearOfferings.find((o) => o.courseOrder === nextOrder) ||
      yearOfferings[0];

    if (matchedOff) {
      setSelectedCourseKey(makeCourseKey(matchedOff.courseOrder, matchedOff.courseName));
      setSelectedDivision(matchedOff.division);
    }
    const carryShift =
      latestShift &&
      activeInstitutionShifts.some((s) => s.name.trim().toLowerCase() === latestShift.toLowerCase())
        ? latestShift
        : '';
    setSelectedShift(carryShift);
    setEnrollmentForm((prev) => ({
      ...prev,
      shift: carryShift,
      enrollmentType: 'Reinscripción',
      docDni: true,
      docBirthCert: true,
    }));
  };

  const handleLoadTransferInstitution = async (instId: string) => {
    setTransferInstId(instId);
    setTransferYears([]);
    setTransferOfferings([]);
    setTransferYearId('');
    setTransferOfferingId('');
    if (!instId) return;
    setLoadingTransferTarget(true);
    try {
      const snap = await loadInstitutionWorkspace(instId, false);
      setTransferYears(snap.academicYears);
      setTransferOfferings(snap.offerings.filter((o) => o.active));
      const matchingYear =
        snap.academicYears.find((y) => editingEnrollment && y.year === editingEnrollment.year) ||
        snap.academicYears[0];
      if (matchingYear) {
        setTransferYearId(matchingYear.id);
        const firstOff = snap.offerings.find(
          (o) => o.active && o.academicYearDocId === matchingYear.id
        );
        setTransferOfferingId(firstOff?.id || '');
      }
    } finally {
      setLoadingTransferTarget(false);
    }
  };

  const handleExecuteTransfer = async () => {
    if (!editingEnrollment || !onTransferInstitution) return;
    const targetInst = otherInstitutions.find((i) => i.id === transferInstId);
    const targetYear = transferYears.find((y) => y.id === transferYearId);
    const targetOff = transferOfferings.find((o) => o.id === transferOfferingId);
    if (!targetInst || !targetYear || !targetOff) {
      setFormError('Seleccioná institución, ciclo lectivo y curso destino para completar el pase.');
      return;
    }
    setTransferring(true);
    setFormError(null);
    try {
      await onTransferInstitution({
        enrollment: editingEnrollment,
        targetInstitution: targetInst,
        targetYear,
        targetOffering: targetOff,
      });
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo completar el pase institucional.');
    } finally {
      setTransferring(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!targetYearDoc) {
      setFormError('Seleccioná un año de inscripción configurado.');
      return;
    }

    if (!selectedCourseKey || !selectedDivision) {
      setFormError(
        `Seleccioná ${levelMeta.unitSingular.toLowerCase()} y ${levelMeta.divisionLabel.toLowerCase()} para ${targetYearNum}.`
      );
      return;
    }

    const cleanShift = selectedShift.trim();
    if (!cleanShift) {
      setFormError('Seleccioná un turno obligatorio antes de guardar la inscripción.');
      return;
    }

    const shiftIsActiveInInst = activeInstitutionShifts.some(
      (s) => s.name.trim().toLowerCase() === cleanShift.toLowerCase()
    );
    const isUnchangedLegacyShift =
      Boolean(editingEnrollment?.shift) &&
      editingEnrollment!.shift.trim().toLowerCase() === cleanShift.toLowerCase();

    if (!shiftIsActiveInInst && !isUnchangedLegacyShift) {
      setFormError(
        `El turno «${cleanShift}» no se encuentra habilitado en la configuración de la institución.`
      );
      return;
    }

    if (!resolvedOffering) {
      const configuredList = offeringsForCourseAndDivision
        .map((o) => formatShiftLabel(o.shift))
        .join(', ');
      const selectedCourseName =
        distinctCourses.find((c) => c.key === selectedCourseKey)?.courseName || '';
      setFormError(
        `No existe una oferta educativa activa para ${selectedCourseName} "${selectedDivision}" en el turno «${cleanShift}» para ${targetYearNum}.${
          configuredList ? ` Turnos habilitados en oferta para esta división: ${configuredList}.` : ''
        }`
      );
      return;
    }

    const finalEnrollmentInput: EnrollmentFormInput = {
      ...enrollmentForm,
      offeringId: resolvedOffering.id,
      shift: resolvedOffering.shift,
    };

    if (editingEnrollment) {
      setSubmitting(true);
      try {
        await onUpdateExisting({
          existing: editingEnrollment,
          offering: resolvedOffering,
          studentInput: studentForm,
          enrollmentInput: finalEnrollmentInput,
        });
        onClose();
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'No se pudo actualizar la inscripción.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'reenroll') {
      if (!selectedStudent) {
        setFormError('Buscá y seleccioná el estudiante existente a reinscribir.');
        return;
      }
      if (alreadyEnrolledInTargetYear) {
        setFormError(
          `Este estudiante ya posee una inscripción activa registrada en el ciclo lectivo ${targetYearNum}.`
        );
        return;
      }
    } else {
      const cleanDni = studentForm.dni.replace(/[^0-9A-Za-z.-]/g, '');
      if (cleanDni.length < 5) {
        setFormError('Ingresá un DNI válido (mínimo 5 caracteres).');
        return;
      }
      if (!studentForm.lastName.trim() || !studentForm.firstName.trim()) {
        setFormError('Completá apellido y nombre del estudiante.');
        return;
      }
      const existingByDni = students.find(
        (s) => s.dni.toLowerCase() === cleanDni.toLowerCase()
      );
      if (existingByDni) {
        setFormError(
          `Ya existe un legajo con DNI ${cleanDni} (${existingByDni.lastName}, ${existingByDni.firstName} · ${existingByDni.permanentCode}). Usá la opción "Reinscribir existente".`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'reenroll' && selectedStudent) {
        await onReenrollExisting({
          student: selectedStudent,
          updatedStudentInput: studentForm,
          academicYear: targetYearDoc,
          offering: resolvedOffering,
          enrollmentInput: finalEnrollmentInput,
        });
      } else {
        await onCreateNew({
          academicYear: targetYearDoc,
          offering: resolvedOffering,
          studentInput: studentForm,
          enrollmentInput: finalEnrollmentInput,
        });
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar la inscripción.');
    } finally {
      setSubmitting(false);
    }
  };

  const tab3Label = templateConfig.showParentBlocks
    ? templateConfig.customFields.length > 0
      ? '3. Grupo Familiar y Campos del Nivel'
      : '3. Madre y Padre (Pág. 2 PDF)'
    : '3. Datos Específicos del Nivel';

  const transferOfferingsForSelectedYear = transferOfferings.filter(
    (o) => o.academicYearDocId === transferYearId
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {editingEnrollment
                ? `Ficha de Inscripción ${editingEnrollment.year} — ${editingEnrollment.studentLastName}, ${editingEnrollment.studentFirstName}`
                : `Registrar inscripción — ${institution.shortName || institution.officialName}`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {institution.educationLevel} · Plantilla activa: {templateConfig.formTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded transition-colors"
            aria-label="Cerrar ventana"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Read-Only Audit Traceability Strip when editing */}
        {editingEnrollment && (
          <div className="px-6 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#0F3D6E] dark:text-sky-400">
                <Lock className="w-3 h-3" />
                {editingEnrollment.enrollmentNumber || editingEnrollment.studentPermanentCode}
              </span>
              <span>
                Registrado por: <strong>{editingEnrollment.createdByName || 'Secretaría'}</strong>
                {editingEnrollment.createdAt ? ` (${formatTimestampAr(editingEnrollment.createdAt)})` : ''}
              </span>
              {editingEnrollment.updatedByName && (
                <span>
                  Última mod.: <strong>{editingEnrollment.updatedByName}</strong>
                  {editingEnrollment.lastModificationType
                    ? ` · ${editingEnrollment.lastModificationType}`
                    : ''}
                </span>
              )}
            </div>
            {canTransfer && (
              <button
                type="button"
                onClick={() => setShowTransferBox((v) => !v)}
                className="inline-flex items-center gap-1 font-semibold text-[#0F3D6E] dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                {showTransferBox ? 'Ocultar pase institucional' : 'Pase a otra institución'}
              </button>
            )}
          </div>
        )}

        {/* Authorized Cross-Institution Transfer Panel */}
        {showTransferBox && canTransfer && (
          <div className="px-6 py-3.5 bg-sky-50/70 dark:bg-sky-950/30 border-b border-sky-200 dark:border-sky-900 space-y-3 shrink-0">
            <div className="text-xs font-semibold text-[#0F3D6E] dark:text-sky-300">
              Pase institucional autorizado (Administrador General) — Se registrará en la auditoría de ambos establecimientos
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Institución destino
                </label>
                <select
                  value={transferInstId}
                  onChange={(e) => void handleLoadTransferInstitution(e.target.value)}
                  className={COMPACT_INPUT_CLASS}
                >
                  <option value="">Seleccionar establecimiento...</option>
                  {otherInstitutions.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.officialName} ({inst.educationLevel})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Ciclo
                </label>
                <select
                  value={transferYearId}
                  disabled={loadingTransferTarget || transferYears.length === 0}
                  onChange={(e) => {
                    const yId = e.target.value;
                    setTransferYearId(yId);
                    const first = transferOfferings.find((o) => o.academicYearDocId === yId);
                    setTransferOfferingId(first?.id || '');
                  }}
                  className={`${COMPACT_INPUT_CLASS} font-mono`}
                >
                  {transferYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.year}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Curso / División destino
                </label>
                <select
                  value={transferOfferingId}
                  disabled={loadingTransferTarget || transferOfferingsForSelectedYear.length === 0}
                  onChange={(e) => setTransferOfferingId(e.target.value)}
                  className={COMPACT_INPUT_CLASS}
                >
                  {transferOfferingsForSelectedYear.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.courseName} "{o.division}" — Turno {formatShiftLabel(o.shift)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  disabled={transferring || !transferOfferingId}
                  onClick={() => void handleExecuteTransfer()}
                  className="w-full px-3 py-1.5 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] disabled:opacity-50"
                >
                  {transferring ? 'Transfiriendo...' : 'Confirmar pase'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Form Tabs Bar */}
        <div className="px-6 pt-3 pb-0 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-800/40 shrink-0">
          <div className="flex items-center gap-1 overflow-x-auto">
            {[
              { id: 'student' as const, label: '1. Estudiante y Ciclo' },
              {
                id: 'docs_tutor' as const,
                label: templateConfig.showParentBlocks
                  ? '2. Documentación y Tutor'
                  : '2. Documentación y Contacto',
              },
              { id: 'parents' as const, label: tab3Label },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === t.id
                    ? 'border-[#0F3D6E] dark:border-sky-400 text-[#0F3D6E] dark:text-sky-400 bg-white dark:bg-slate-900 rounded-t-md'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {!editingEnrollment && (
            <div className="flex items-center gap-1 p-0.5 mb-2 bg-slate-200/70 dark:bg-slate-800 rounded-md">
              <button
                type="button"
                onClick={() => {
                  setMode('new');
                  setSelectedStudentId('');
                  setStudentForm(createEmptyStudentForm(institution.locality));
                  setEnrollmentForm((p) => ({ ...p, enrollmentType: 'Ingresante' }));
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded ${
                  mode === 'new'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Nuevo legajo
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('reenroll');
                  setEnrollmentForm((p) => ({ ...p, enrollmentType: 'Reinscripción' }));
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded ${
                  mode === 'reenroll'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Reinscribir existente
              </button>
            </div>
          )}
        </div>

        {/* Form Content */}
        <form onSubmit={handleSubmit} className="overflow-y-auto flex-1 px-6 py-5 space-y-5">
          {/* TAB 1: STUDENT, ACADEMIC YEAR, BIRTH, HEALTH, TRANSPORT */}
          {activeTab === 'student' && (
            <div className="space-y-5">
              {!editingEnrollment && mode === 'reenroll' && (
                <div className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Seleccionar estudiante del padrón permanente
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={studentQuery}
                      onChange={(e) => setStudentQuery(e.target.value)}
                      placeholder="Buscar por apellido, nombre, DNI o legajo..."
                      className={`${INPUT_CLASS} pl-9`}
                    />
                  </div>
                  <div className="border border-slate-200 dark:border-slate-700 rounded-md divide-y divide-slate-100 dark:divide-slate-800 max-h-36 overflow-y-auto">
                    {matchingStudents.map((stu) => {
                      const active = stu.id === selectedStudentId;
                      return (
                        <button
                          key={stu.id}
                          type="button"
                          onClick={() => handleSelectExistingStudent(stu)}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between text-xs ${
                            active
                              ? 'bg-[#EEF4FA] dark:bg-sky-950/60'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {stu.lastName}, {stu.firstName}{' '}
                            <span className="font-mono font-normal text-[#0F3D6E] dark:text-sky-400 ml-1">
                              {stu.permanentCode}
                            </span>
                            <span className="font-mono font-normal text-slate-500 dark:text-slate-400 ml-2">
                              DNI {stu.dni}
                            </span>
                          </span>
                          {active && <Check className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Academic placement — independent Año, Nivel, Curso, División, Turno */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Año de inscripción *
                  </label>
                  <select
                    value={targetYearNum}
                    disabled={Boolean(editingEnrollment)}
                    onChange={(e) => setTargetYearNum(Number(e.target.value))}
                    className={`${INPUT_CLASS} font-mono tabular-nums disabled:opacity-60`}
                  >
                    {sortedYears.map((ay) => (
                      <option key={ay.id} value={ay.year}>
                        {ay.year}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-9">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Nivel educativo
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={institution.educationLevel}
                    className={`${INPUT_CLASS} bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 cursor-default`}
                  />
                </div>

                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {levelMeta.unitSingular} *
                  </label>
                  <select
                    required
                    value={selectedCourseKey}
                    onChange={(e) => setSelectedCourseKey(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    {distinctCourses.length === 0 ? (
                      <option value="">Sin oferta configurada para {targetYearNum}</option>
                    ) : (
                      distinctCourses.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.courseName}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {levelMeta.divisionLabel} *
                  </label>
                  <select
                    required
                    value={selectedDivision}
                    disabled={distinctDivisions.length === 0}
                    onChange={(e) => setSelectedDivision(e.target.value)}
                    className={`${INPUT_CLASS} disabled:opacity-60`}
                  >
                    {distinctDivisions.length === 0 ? (
                      <option value="">—</option>
                    ) : (
                      distinctDivisions.map((div) => (
                        <option key={div} value={div}>
                          {div}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Turno *
                  </label>
                  <select
                    required
                    value={selectedShift}
                    onChange={(e) => setSelectedShift(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">
                      {editingEnrollment && !(editingEnrollment.shift || '').trim()
                        ? 'Sin especificar — seleccionar turno...'
                        : 'Seleccionar turno...'}
                    </option>
                    {activeInstitutionShifts.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                    {selectedShift &&
                      !activeInstitutionShifts.some(
                        (s) => s.name.trim().toLowerCase() === selectedShift.trim().toLowerCase()
                      ) && (
                        <option value={selectedShift}>{selectedShift} (histórico)</option>
                      )}
                  </select>
                </div>

                {/* Offering orientation & availability feedback */}
                <div className="sm:col-span-12 -mt-1">
                  {resolvedOffering ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {levelMeta.orientationLabel}:{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {resolvedOffering.orientation}
                      </span>{' '}
                      · {resolvedOffering.cycle} · Cupo estimado: {resolvedOffering.capacity}
                    </p>
                  ) : selectedShift ? (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                      No hay una oferta educativa activa para esta división en turno «{selectedShift}» ({targetYearNum}).
                      {offeringsForCourseAndDivision.length > 0 && (
                        <>
                          {' '}
                          Turnos configurados en oferta:{' '}
                          {offeringsForCourseAndDivision.map((o) => formatShiftLabel(o.shift)).join(', ')}.
                        </>
                      )}
                    </p>
                  ) : offeringsForCourseAndDivision.length > 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Turnos habilitados en oferta para esta división:{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {offeringsForCourseAndDivision.map((o) => formatShiftLabel(o.shift)).join(', ')}
                      </span>
                    </p>
                  ) : null}
                </div>

                <div className={templateConfig.showRepeaterField ? 'sm:col-span-3' : 'sm:col-span-4'}>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Condición
                  </label>
                  <select
                    value={enrollmentForm.enrollmentType}
                    onChange={(e) => {
                      const val = e.target.value as EnrollmentType;
                      setEnrollmentForm((prev) => ({
                        ...prev,
                        enrollmentType: val,
                        isRepeater: val === 'Repitente' ? true : prev.isRepeater,
                      }));
                    }}
                    className={INPUT_CLASS}
                  >
                    <option value="Ingresante">Ingresante</option>
                    <option value="Reinscripción">Reinscripción</option>
                    <option value="Pase">Pase</option>
                    {templateConfig.showRepeaterField && <option value="Repitente">Repitente</option>}
                  </select>
                </div>

                {templateConfig.showRepeaterField && (
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      ¿Es repitente?
                    </label>
                    <select
                      value={enrollmentForm.isRepeater ? 'si' : 'no'}
                      onChange={(e) =>
                        setEnrollmentForm((prev) => ({
                          ...prev,
                          isRepeater: e.target.value === 'si',
                        }))
                      }
                      className={INPUT_CLASS}
                    >
                      <option value="no">No</option>
                      <option value="si">Sí</option>
                    </select>
                  </div>
                )}

                <div className={templateConfig.showRepeaterField ? 'sm:col-span-3' : 'sm:col-span-4'}>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Estado
                  </label>
                  <select
                    value={enrollmentForm.status}
                    onChange={(e) =>
                      setEnrollmentForm((prev) => ({
                        ...prev,
                        status: e.target.value as EnrollmentStatus,
                      }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="Confirmada">Confirmada</option>
                    <option value="Pendiente">Pendiente</option>
                    <option value="Baja">Baja</option>
                    <option value="Egresado">Egresado</option>
                  </select>
                </div>

                <div className={templateConfig.showRepeaterField ? 'sm:col-span-3' : 'sm:col-span-4'}>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Fecha inscr.
                  </label>
                  <input
                    type="date"
                    value={enrollmentForm.enrollmentDate}
                    onChange={(e) =>
                      setEnrollmentForm((prev) => ({ ...prev, enrollmentDate: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
              </div>

              {alreadyEnrolledInTargetYear && (
                <p className="text-xs text-red-700 dark:text-red-400 font-medium">
                  Este estudiante ya está inscripto en el ciclo lectivo {targetYearNum}.
                </p>
              )}

              {/* Student Personal & Birth Details */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    DNI *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.dni}
                    value={studentForm.dni}
                    onChange={(e) => setStudentForm((p) => ({ ...p, dni: e.target.value }))}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Apellido *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.name}
                    value={studentForm.lastName}
                    onChange={(e) => setStudentForm((p) => ({ ...p, lastName: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Nombre *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.name}
                    value={studentForm.firstName}
                    onChange={(e) => setStudentForm((p) => ({ ...p, firstName: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Fecha nac.
                  </label>
                  <input
                    type="date"
                    value={studentForm.birthDate}
                    onChange={(e) => setStudentForm((p) => ({ ...p, birthDate: e.target.value }))}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Lugar de nacimiento
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.birthPlace}
                    value={studentForm.extendedInfo.birthPlace}
                    onChange={(e) =>
                      setStudentForm((p) => ({
                        ...p,
                        extendedInfo: { ...p.extendedInfo, birthPlace: e.target.value },
                      }))
                    }
                    placeholder="Ej. San Miguel de Tucumán, Tucumán"
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Género
                  </label>
                  <select
                    value={studentForm.gender}
                    onChange={(e) => setStudentForm((p) => ({ ...p, gender: e.target.value }))}
                    className={INPUT_CLASS}
                  >
                    <option value="">—</option>
                    <option value="Femenino">Femenino</option>
                    <option value="Masculino">Masculino</option>
                    <option value="Otro">Otro</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Nacionalidad
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.nationality}
                    value={studentForm.nationality}
                    onChange={(e) => setStudentForm((p) => ({ ...p, nationality: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="sm:col-span-6">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Domicilio
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.address}
                    value={studentForm.address}
                    onChange={(e) => setStudentForm((p) => ({ ...p, address: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Localidad
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.locality}
                    value={studentForm.locality}
                    onChange={(e) => setStudentForm((p) => ({ ...p, locality: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Teléfono estudiante
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.phone}
                    value={studentForm.phone}
                    onChange={(e) => setStudentForm((p) => ({ ...p, phone: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {levelMeta.originSchoolLabel}
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.originSchool}
                    value={studentForm.originSchool}
                    onChange={(e) => setStudentForm((p) => ({ ...p, originSchool: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Obra social
                  </label>
                  <select
                    value={studentForm.extendedInfo.hasHealthInsurance}
                    onChange={(e) =>
                      setStudentForm((p) => ({
                        ...p,
                        extendedInfo: {
                          ...p.extendedInfo,
                          hasHealthInsurance: e.target.value as YesNoUnknown,
                        },
                      }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="">—</option>
                    <option value="si">Sí</option>
                    <option value="no">No</option>
                  </select>
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Nombre de obra social
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.healthInsurance}
                    value={studentForm.healthInsurance}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, healthInsurance: e.target.value }))
                    }
                    placeholder="Ej. Subsidio de Salud, OSDE..."
                    className={INPUT_CLASS}
                  />
                </div>

                {/* Distance, Transport, Siblings (conditional by template) */}
                {templateConfig.showTransportBlock && (
                  <>
                    <div className="sm:col-span-4">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Distancia del domicilio
                      </label>
                      <select
                        value={studentForm.extendedInfo.distanceToSchool}
                        onChange={(e) =>
                          setStudentForm((p) => ({
                            ...p,
                            extendedInfo: { ...p.extendedInfo, distanceToSchool: e.target.value },
                          }))
                        }
                        className={INPUT_CLASS}
                      >
                        {DISTANCE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt || 'Sin especificar'}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Medio de transporte
                      </label>
                      <select
                        value={studentForm.extendedInfo.transportMode}
                        onChange={(e) =>
                          setStudentForm((p) => ({
                            ...p,
                            extendedInfo: { ...p.extendedInfo, transportMode: e.target.value },
                          }))
                        }
                        className={INPUT_CLASS}
                      >
                        {TRANSPORT_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt || 'Sin especificar'}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ¿Hermanos en la institución?
                      </label>
                      <select
                        value={studentForm.extendedInfo.hasSiblingsInSchool}
                        onChange={(e) =>
                          setStudentForm((p) => ({
                            ...p,
                            extendedInfo: {
                              ...p.extendedInfo,
                              hasSiblingsInSchool: e.target.value as YesNoUnknown,
                            },
                          }))
                        }
                        className={INPUT_CLASS}
                      >
                        <option value="">Sin especificar</option>
                        <option value="si">Sí</option>
                        <option value="no">No</option>
                      </select>
                    </div>

                    <div className="sm:col-span-6">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Hermanos en la institución (nombres y {levelMeta.unitSingular.toLowerCase()})
                      </label>
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.siblingsDetail}
                        value={studentForm.extendedInfo.siblingsDetail}
                        onChange={(e) =>
                          setStudentForm((p) => ({
                            ...p,
                            extendedInfo: { ...p.extendedInfo, siblingsDetail: e.target.value },
                          }))
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                  </>
                )}

                <div className={templateConfig.showTransportBlock ? 'sm:col-span-6' : 'sm:col-span-12'}>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Observaciones médicas / Alergias
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.medicalNotes}
                    value={studentForm.medicalNotes}
                    onChange={(e) => setStudentForm((p) => ({ ...p, medicalNotes: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: DOCUMENTATION & GUARDIAN */}
          {activeTab === 'docs_tutor' && (
            <div className="space-y-5">
              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Control de documentación ({targetYearNum}) — Marcá los documentos presentados
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {docKeys.map((key, idx) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-md px-3 py-2.5 cursor-pointer"
                    >
                      <span className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                        <input
                          type="checkbox"
                          checked={enrollmentForm[key]}
                          onChange={(e) =>
                            setEnrollmentForm((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                          className="rounded border-slate-300 dark:border-slate-600"
                        />
                        <span>{docLabels[idx] || `Documento ${idx + 1}`}</span>
                      </span>
                      <span
                        className={`text-[10px] font-semibold ${
                          enrollmentForm[key]
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {enrollmentForm[key] ? 'Presentado' : 'Pendiente'}
                      </span>
                    </label>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Observaciones de secretaría / documentación adeudada
                  </label>
                  <textarea
                    rows={2}
                    maxLength={FIELD_LIMITS.observations}
                    value={enrollmentForm.observations}
                    onChange={(e) =>
                      setEnrollmentForm((prev) => ({ ...prev, observations: e.target.value }))
                    }
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {templateConfig.showParentBlocks
                    ? 'Tutor / Adulto responsable'
                    : 'Contacto de emergencia / Referente'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Apellido y Nombre
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.guardianName}
                      value={studentForm.guardianName}
                      onChange={(e) =>
                        setStudentForm((p) => ({ ...p, guardianName: e.target.value }))
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Vínculo / Parentesco
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.guardianRelation}
                      value={studentForm.guardianRelation}
                      onChange={(e) =>
                        setStudentForm((p) => ({ ...p, guardianRelation: e.target.value }))
                      }
                      placeholder="Madre, Padre, Tutor, Pareja..."
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      DNI referente
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.dni}
                      value={studentForm.guardianDni}
                      onChange={(e) =>
                        setStudentForm((p) => ({ ...p, guardianDni: e.target.value }))
                      }
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Teléfono principal
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.phone}
                      value={studentForm.guardianPhone}
                      onChange={(e) =>
                        setStudentForm((p) => ({ ...p, guardianPhone: e.target.value }))
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Teléfono alternativo
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.phone}
                      value={studentForm.guardianAltPhone}
                      onChange={(e) =>
                        setStudentForm((p) => ({ ...p, guardianAltPhone: e.target.value }))
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Correo electrónico
                    </label>
                    <input
                      type="email"
                      maxLength={FIELD_LIMITS.email}
                      value={studentForm.extendedInfo.guardianEmail || studentForm.email}
                      onChange={(e) =>
                        setStudentForm((p) => ({
                          ...p,
                          email: e.target.value,
                          extendedInfo: { ...p.extendedInfo, guardianEmail: e.target.value },
                        }))
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PARENTS AND/OR LEVEL-SPECIFIC CUSTOM FIELDS */}
          {activeTab === 'parents' && (
            <div className="space-y-4">
              {templateConfig.showParentBlocks && (
                <>
                  <ParentFormFields
                    title="Datos completos de la Madre"
                    value={studentForm.extendedInfo.mother}
                    onChange={(mother) =>
                      setStudentForm((p) => ({
                        ...p,
                        extendedInfo: { ...p.extendedInfo, mother },
                      }))
                    }
                  />
                  <ParentFormFields
                    title="Datos completos del Padre"
                    value={studentForm.extendedInfo.father}
                    onChange={(father) =>
                      setStudentForm((p) => ({
                        ...p,
                        extendedInfo: { ...p.extendedInfo, father },
                      }))
                    }
                  />
                </>
              )}

              {templateConfig.customFields.length > 0 && (
                <div className="space-y-3 border border-slate-200 dark:border-slate-700 rounded-md p-4 bg-slate-50/40 dark:bg-slate-800/30">
                  <h4 className="text-xs font-bold text-[#0F3D6E] dark:text-sky-400 uppercase tracking-wide">
                    Campos específicos — {institution.educationLevel}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {templateConfig.customFields.map((cf) => {
                      const currVal = studentForm.extendedInfo.customValues?.[cf.key] || '';
                      const setVal = (nextVal: string) =>
                        setStudentForm((p) => ({
                          ...p,
                          extendedInfo: {
                            ...p.extendedInfo,
                            customValues: {
                              ...(p.extendedInfo.customValues || {}),
                              [cf.key]: nextVal,
                            },
                          },
                        }));

                      return (
                        <div key={cf.key}>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            {cf.label}
                          </label>
                          {cf.type === 'yesno' ? (
                            <select
                              value={currVal}
                              onChange={(e) => setVal(e.target.value)}
                              className={COMPACT_INPUT_CLASS}
                            >
                              <option value="">Sin especificar</option>
                              <option value="si">Sí</option>
                              <option value="no">No</option>
                            </select>
                          ) : (
                            <input
                              type="text"
                              maxLength={FIELD_LIMITS.customFieldValue}
                              value={currVal}
                              onChange={(e) => setVal(e.target.value)}
                              className={COMPACT_INPUT_CLASS}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {!templateConfig.showParentBlocks && templateConfig.customFields.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-md">
                  Esta institución no tiene bloques de madre/padre ni campos personalizados adicionales configurados. Podés agregarlos desde Configuración de Instituciones.
                </div>
              )}
            </div>
          )}

          {formError && (
            <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md px-3.5 py-2.5">
              {formError}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              {editingEnrollment && onPreviewPdf && (
                <button
                  type="button"
                  onClick={() => onPreviewPdf(editingEnrollment)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/60 hover:bg-[#DCE8F5] dark:hover:bg-sky-900/60 rounded-md transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  GENERAR FICHA PDF
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || alreadyEnrolledInTargetYear}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 disabled:opacity-50 transition-colors"
              >
                {submitting
                  ? 'Guardando...'
                  : editingEnrollment
                    ? 'Guardar cambios'
                    : mode === 'reenroll'
                      ? `Confirmar reinscripción ${targetYearNum}`
                      : `Registrar inscripción ${targetYearNum}`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
