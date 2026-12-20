import { useMemo, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import {
  buildFichaFileName,
  downloadSingleFichaPdf,
  formatIsoDateAr,
  resolveFichaData,
  type ResolvedFichaData,
} from '../lib/pdfFichaGenerator';
import type {
  Enrollment,
  Institution,
  ParentInfo,
  Student,
  YesNoUnknown,
} from '../types/school';

interface FichaPdfPreviewModalProps {
  open: boolean;
  enrollment: Enrollment | null;
  student: Student | null;
  allStudentEnrollments?: Enrollment[];
  institution: Institution | null;
  onClose: () => void;
  onSelectEnrollment?: (enrollment: Enrollment) => void;
  onPdfGenerated?: (fileName: string, enrollment: Enrollment) => void;
}

function InstitutionShieldOrLogo({
  logoDataUrl,
  shortName,
}: {
  logoDataUrl: string;
  shortName: string;
}) {
  if (logoDataUrl && /^data:image\/(png|jpeg);base64,/.test(logoDataUrl)) {
    return (
      <img
        src={logoDataUrl}
        alt={`Escudo de ${shortName}`}
        className="w-14 h-16 object-contain shrink-0"
      />
    );
  }
  return (
    <svg viewBox="0 0 64 76" className="w-14 h-16 shrink-0" aria-hidden="true">
      <path d="M4 4 H60 V46 L32 72 L4 46 Z" fill="#FFFFFF" stroke="#0F3D6E" strokeWidth="3" />
      <rect x="5.5" y="5.5" width="53" height="17" fill="#74ACDF" />
      <rect x="5.5" y="22.5" width="53" height="2.5" fill="#0F3D6E" />
      <circle cx="32" cy="14" r="4.2" fill="#FFFFFF" />
      <g stroke="#0F3D6E" strokeWidth="2" fill="none">
        <line x1="32" y1="32" x2="32" y2="48" />
        <path d="M32 34 L17 31 V46 L32 48" />
        <path d="M32 34 L47 31 V46 L32 48" />
      </g>
      <text
        x="32"
        y="61"
        textAnchor="middle"
        fontSize="8"
        fontWeight="700"
        fill="#0F3D6E"
        fontFamily="sans-serif"
      >
        {(shortName || 'INST').slice(0, 7).toUpperCase()}
      </text>
    </svg>
  );
}

function CheckMarkBox({ checked, label }: { checked: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-900">
      <span className="inline-flex items-center justify-center w-3.5 h-3.5 border border-slate-800 text-[10px] font-bold leading-none">
        {checked ? '✕' : ''}
      </span>
      <span>{label}</span>
    </span>
  );
}

function PreviewField({
  label,
  value,
  className = '',
  mono = false,
}: {
  label: string;
  value?: string;
  className?: string;
  mono?: boolean;
}) {
  return (
    <div className={`border border-slate-400 px-2 py-1 min-h-[36px] ${className}`}>
      <div className="text-[8.5px] font-bold uppercase tracking-wide text-slate-500 leading-tight">
        {label}
      </div>
      <div
        className={`text-[11px] text-slate-900 mt-0.5 break-words leading-snug ${
          mono ? 'font-mono tabular-nums' : ''
        }`}
      >
        {value || '\u00A0'}
      </div>
    </div>
  );
}

function PreviewYesNo({
  label,
  value,
  className = '',
}: {
  label: string;
  value: YesNoUnknown;
  className?: string;
}) {
  return (
    <div className={`border border-slate-400 px-2 py-1 min-h-[36px] ${className}`}>
      <div className="text-[8.5px] font-bold uppercase tracking-wide text-slate-500 leading-tight">
        {label}
      </div>
      <div className="flex items-center gap-4 mt-1">
        <CheckMarkBox checked={value === 'si'} label="Sí" />
        <CheckMarkBox checked={value === 'no'} label="No" />
      </div>
    </div>
  );
}

function PreviewParentBlock({ title, parent }: { title: string; parent: ParentInfo }) {
  const eduVal = (parent.education || '').toLowerCase();
  const eduOpts = [
    { label: 'Primaria Inc.', match: 'primaria incompleta' },
    { label: 'Primaria Comp.', match: 'primaria completa' },
    { label: 'Secundaria Inc.', match: 'secundaria incompleta' },
    { label: 'Secundaria Comp.', match: 'secundaria completa' },
    { label: 'Terciario / Univ.', match: 'terciario' },
  ];

  return (
    <div>
      <div className="bg-[#0F3D6E] text-white text-[10px] font-bold uppercase tracking-wide px-2.5 py-1 print:bg-slate-800">
        {title}
      </div>
      <div className="grid grid-cols-12">
        <PreviewField label="Apellido y Nombre" value={parent.fullName} className="col-span-8" />
        <PreviewField label="D.N.I." value={parent.dni} mono className="col-span-4" />

        <PreviewField
          label="Fecha de Nacimiento"
          value={formatIsoDateAr(parent.birthDate)}
          mono
          className="col-span-3"
        />
        <PreviewField label="Teléfono / Celular" value={parent.phone} mono className="col-span-3" />
        <PreviewField label="Domicilio" value={parent.address} className="col-span-6" />

        <div className="col-span-12 border border-slate-400 px-2 py-1.5">
          <div className="text-[8.5px] font-bold uppercase tracking-wide text-slate-500">
            Escolaridad alcanzada
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 mt-1">
            {eduOpts.map((opt) => {
              const checked =
                eduVal !== '' &&
                (eduVal.includes(opt.match) ||
                  (opt.match === 'terciario' && eduVal.includes('universit')));
              return <CheckMarkBox key={opt.label} checked={checked} label={opt.label} />;
            })}
          </div>
        </div>

        <PreviewField label="Ocupación / Oficio / Profesión" value={parent.occupation} className="col-span-6" />
        <PreviewField label="Situación Laboral" value={parent.employmentStatus} className="col-span-6" />

        <PreviewYesNo label="¿Percibe Planes Sociales?" value={parent.socialPlan} className="col-span-3" />
        <PreviewField label="¿Cuál plan social?" value={parent.socialPlanDetail} className="col-span-5" />
        <PreviewYesNo label="Asignación Univ. por Hijo (AUH)" value={parent.auh} className="col-span-4" />
      </div>
    </div>
  );
}

function PreviewTraceabilityFooter({
  data,
  pageNum,
}: {
  data: ResolvedFichaData;
  pageNum: number;
}) {
  return (
    <div className="pt-2 border-t border-slate-300 flex items-start justify-between gap-4 text-[9px] text-slate-500">
      <div className="space-y-0.5">
        <div>
          Registrado por: <strong className="text-slate-700">{data.createdByName || 'Secretaría Institucional'}</strong>
          {' · '}Fecha y hora: <span className="font-mono">{data.createdAtFormatted || data.enrollmentDateFormatted || '—'}</span>
          {' · '}N.º de Inscripción: <span className="font-mono font-semibold text-slate-700">{data.enrollmentNumber}</span>
        </div>
        <div className="text-[8.5px] text-slate-400">
          {data.schoolName} · {data.educationLevel}
          {data.schoolCue ? ` · CUE ${data.schoolCue}` : ''}
        </div>
      </div>
      <span className="font-semibold text-slate-600 shrink-0">Página {pageNum} de 2</span>
    </div>
  );
}

function FichaA4Sheets({ data }: { data: ResolvedFichaData }) {
  const tc = data.templateConfig;
  const meta = data.levelMeta;
  let secNum = 1;

  return (
    <div className="space-y-6 print:space-y-0">
      {/* PAGE 1 — A4 SHEET (Always crisp white paper) */}
      <div className="ficha-a4-page bg-white border border-slate-300 mx-auto w-full max-w-[794px] p-6 sm:p-8 text-slate-900 space-y-3.5 print:border-0 print:p-0 print:max-w-none print:break-after-page">
        {/* Institutional Header */}
        <div className="border-2 border-[#0F3D6E] grid grid-cols-12 items-stretch">
          <div className="col-span-9 p-3 flex items-center gap-3.5">
            <InstitutionShieldOrLogo
              logoDataUrl={data.logoDataUrl}
              shortName={data.institutionShortName}
            />
            <div className="min-w-0">
              <div className="text-[9.5px] font-bold uppercase tracking-wide text-[#0F3D6E]">
                {tc.headerSubtitle || 'Gobierno de Tucumán — Ministerio de Educación'}
              </div>
              <div className="text-sm sm:text-base font-bold uppercase text-slate-900 leading-tight mt-0.5">
                {data.schoolName}
              </div>
              <div className="text-[10px] font-semibold text-[#0F3D6E] mt-0.5">
                {data.educationLevel}
                {data.modality ? ` · ${data.modality}` : ''}
              </div>
              <div className="text-[10px] text-slate-600 mt-0.5">
                {[data.schoolAddress, data.schoolLocality, data.schoolDepartment, data.schoolProvince]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {(data.schoolCue || data.schoolPhone || data.directorName) && (
                <div className="text-[9.5px] text-slate-600 mt-0.5">
                  {[
                    data.schoolCue ? `C.U.E.: ${data.schoolCue}` : '',
                    data.schoolPhone ? `Tel.: ${data.schoolPhone}` : '',
                    data.directorName ? `Dirección: ${data.directorName}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
          </div>
          <div className="col-span-3 bg-slate-100 border-l-2 border-[#0F3D6E] p-2.5 flex flex-col items-center justify-center text-center">
            <div className="text-[9px] font-bold uppercase text-[#0F3D6E]">
              Ficha de Inscripción
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-[#0F3D6E] mt-0.5">
              CICLO {data.year}
            </div>
            <div className="text-[9.5px] font-mono font-bold text-slate-900 mt-0.5">
              {data.enrollmentNumber}
            </div>
            <div className="text-[9.5px] font-mono text-slate-700">
              Legajo: {data.permanentCode}
            </div>
            <div className="text-[9px] text-slate-600 font-mono">
              Fecha: {data.enrollmentDateFormatted || '____/____/______'}
            </div>
          </div>
        </div>

        {/* Section 1 */}
        <div>
          <div className="bg-[#0F3D6E] text-white text-[10px] font-bold uppercase tracking-wide px-2.5 py-1">
            {secNum++}. Datos Académicos de la Inscripción — {data.educationLevel}
          </div>
          <div className="grid grid-cols-12">
            <PreviewField label={meta.unitSingular} value={data.courseName} className="col-span-3" />
            <PreviewField label={meta.divisionLabel} value={data.division} className="col-span-2" />
            <PreviewField label="Turno" value={data.shift} className="col-span-2" />
            <PreviewField
              label={`Ciclo y ${meta.orientationLabel}`}
              value={`${data.cycle} — ${data.orientation}`}
              className="col-span-5"
            />
            {tc.showRepeaterField ? (
              <>
                <PreviewField
                  label={meta.originSchoolLabel}
                  value={data.originSchool}
                  className="col-span-7"
                />
                <PreviewField label="Condición" value={data.enrollmentType} className="col-span-2" />
                <PreviewYesNo label="¿Es Repitente?" value={data.isRepeater} className="col-span-3" />
              </>
            ) : (
              <>
                <PreviewField
                  label={meta.originSchoolLabel}
                  value={data.originSchool}
                  className="col-span-8"
                />
                <PreviewField
                  label="Condición de Inscripción"
                  value={data.enrollmentType}
                  className="col-span-4"
                />
              </>
            )}
          </div>
        </div>

        {/* Section 2 */}
        <div>
          <div className="bg-[#0F3D6E] text-white text-[10px] font-bold uppercase tracking-wide px-2.5 py-1">
            {secNum++}. Datos Personales y de Nacimiento del Estudiante
          </div>
          <div className="grid grid-cols-12">
            <PreviewField label="Apellido/s" value={data.lastName.toUpperCase()} className="col-span-6" />
            <PreviewField label="Nombre/s" value={data.firstName} className="col-span-6" />

            <PreviewField label="D.N.I." value={data.dni} mono className="col-span-3" />
            <PreviewField label="Fecha de Nacimiento" value={data.birthDateFormatted} mono className="col-span-3" />
            <PreviewField label="Edad" value={data.ageText} className="col-span-2" />
            <PreviewField label="Género / Sexo" value={data.gender} className="col-span-4" />

            <PreviewField label="Lugar de Nacimiento" value={data.birthPlace} className="col-span-8" />
            <PreviewField label="Nacionalidad" value={data.nationality} className="col-span-4" />

            <PreviewField label="Domicilio Actual" value={data.address} className="col-span-8" />
            <PreviewField label="Localidad" value={data.locality} className="col-span-4" />

            <PreviewYesNo label="¿Tiene Obra Social?" value={data.hasHealthInsurance} className="col-span-3" />
            <PreviewField label="Nombre de Obra Social" value={data.healthInsurance} className="col-span-4" />
            <PreviewField label="Observaciones Médicas / Alergias" value={data.medicalNotes} className="col-span-5" />
          </div>
        </div>

        {/* Section 3 (Optional) */}
        {tc.showTransportBlock && (
          <div>
            <div className="bg-[#0F3D6E] text-white text-[10px] font-bold uppercase tracking-wide px-2.5 py-1">
              {secNum++}. Traslado y Hermanos en la Institución
            </div>
            <div className="grid grid-cols-12">
              <PreviewField label="Distancia del Domicilio" value={data.distanceToSchool} className="col-span-4" />
              <PreviewField label="Medio de Transporte" value={data.transportMode} className="col-span-4" />
              <PreviewYesNo label="¿Hermanos en la Institución?" value={data.hasSiblingsInSchool} className="col-span-4" />
              <PreviewField label="Detalle de Hermanos" value={data.siblingsDetail} className="col-span-12" />
            </div>
          </div>
        )}

        {/* Section: Docs */}
        <div>
          <div className="bg-[#0F3D6E] text-white text-[10px] font-bold uppercase tracking-wide px-2.5 py-1">
            {secNum++}. Control de Documentación Presentada
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2">
            {data.docs.map((d) => (
              <div
                key={d.label}
                className="border border-slate-400 px-2.5 py-1.5 flex items-center justify-between gap-2"
              >
                <span className="text-[10.5px] font-semibold text-slate-900">{d.label}</span>
                <div className="flex items-center gap-3 shrink-0">
                  <CheckMarkBox checked={d.presented} label="Presentado" />
                  <CheckMarkBox checked={!d.presented} label="Pendiente" />
                </div>
              </div>
            ))}
          </div>
          <PreviewField
            label="Observaciones de Secretaría / Documentación Adeudada"
            value={data.observations}
          />
        </div>

        {/* Section: Guardian / Emergency */}
        <div>
          <div className="bg-[#0F3D6E] text-white text-[10px] font-bold uppercase tracking-wide px-2.5 py-1">
            {secNum++}.{' '}
            {tc.showParentBlocks
              ? 'Datos del Tutor / Adulto Responsable'
              : 'Datos de Contacto y Referente de Emergencia'}
          </div>
          <div className="grid grid-cols-12">
            <PreviewField
              label={tc.showParentBlocks ? 'Apellido y Nombre del Tutor' : 'Contacto de Emergencia'}
              value={data.guardianName}
              className="col-span-8"
            />
            <PreviewField label="Vínculo / Parentesco" value={data.guardianRelation} className="col-span-4" />
            <PreviewField label="D.N.I." value={data.guardianDni} mono className="col-span-4" />
            <PreviewField label="Teléfono Principal" value={data.guardianPhone} mono className="col-span-4" />
            <PreviewField
              label="Teléfono Alternativo"
              value={data.guardianAltPhone || data.phone}
              mono
              className="col-span-4"
            />
            <PreviewField label="Correo Electrónico de Contacto" value={data.guardianEmail} className="col-span-7" />
            <PreviewField label="Teléfono del Estudiante" value={data.phone} mono className="col-span-5" />
          </div>
        </div>

        <PreviewTraceabilityFooter data={data} pageNum={1} />
      </div>

      {/* PAGE 2 — A4 SHEET */}
      <div className="ficha-a4-page bg-white border border-slate-300 mx-auto w-full max-w-[794px] p-6 sm:p-8 text-slate-900 space-y-4 print:border-0 print:p-0 print:max-w-none">
        <div className="border-2 border-[#0F3D6E] px-3 py-2">
          <div className="text-[9.5px] font-bold uppercase tracking-wide text-[#0F3D6E]">
            {tc.headerSubtitle || 'Gobierno de Tucumán — Ministerio de Educación'} · {data.schoolName}
          </div>
          <div className="text-[11px] font-medium text-slate-900 mt-0.5">
            ESTUDIANTE: <strong>{data.lastName.toUpperCase()}, {data.firstName}</strong> ·{' '}
            <strong>
              {data.courseName} "{data.division}"
            </strong>{' '}
            · CICLO: <strong className="font-mono">{data.year}</strong> ·{' '}
            <strong className="font-mono">{data.enrollmentNumber}</strong>
          </div>
        </div>

        {tc.showParentBlocks ? (
          <>
            <PreviewParentBlock title={`${secNum++}. Datos Completos de la Madre`} parent={data.mother} />
            <PreviewParentBlock title={`${secNum++}. Datos Completos del Padre`} parent={data.father} />
          </>
        ) : null}

        {data.customFields.length > 0 && (
          <div>
            <div className="bg-[#0F3D6E] text-white text-[10px] font-bold uppercase tracking-wide px-2.5 py-1">
              {secNum++}. Datos Específicos — {data.educationLevel}
            </div>
            <div className="grid grid-cols-12">
              {data.customFields.map((cf) =>
                cf.type === 'yesno' ? (
                  <PreviewYesNo
                    key={cf.key}
                    label={cf.label}
                    value={(cf.value as YesNoUnknown) || ''}
                    className="col-span-6"
                  />
                ) : (
                  <PreviewField key={cf.key} label={cf.label} value={cf.value} className="col-span-6" />
                )
              )}
            </div>
          </div>
        )}

        {/* Declaration & Signatures */}
        <div>
          <div className="bg-[#0F3D6E] text-white text-[10px] font-bold uppercase tracking-wide px-2.5 py-1">
            {secNum++}. Declaración Jurada y Conformidad de Inscripción
          </div>
          <div className="border border-slate-400 p-4 space-y-5">
            <p className="text-[11px] text-slate-800 leading-relaxed">
              Declaro bajo juramento que los datos consignados en la presente ficha de inscripción son
              verídicos y completos, comprometiéndome a notificar a las autoridades institucionales ante
              cualquier cambio de domicilio, teléfonos de contacto o situación personal/familiar durante
              el ciclo lectivo vigente.
            </p>
            <p className="text-[11px] text-slate-800">
              {data.schoolLocality || 'Tucumán'}, {data.schoolProvince}, _______ de __________________________ de{' '}
              <span className="font-mono font-semibold">{data.year}</span>
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-8">
              <div className="space-y-2.5">
                <div className="border-t border-slate-800 pt-1 text-center text-[10.5px] font-bold">
                  {tc.showParentBlocks ? 'Firma del Tutor / Responsable' : 'Firma del Estudiante / Responsable'}
                </div>
                <div className="text-[10.5px] text-slate-700">
                  Aclaración: ____________________________________
                </div>
                <div className="text-[10.5px] text-slate-700">
                  D.N.I.: ________________________________________
                </div>
              </div>
              <div className="space-y-2.5">
                <div className="border-t border-slate-800 pt-1 text-center text-[10.5px] font-bold">
                  Firma y Sello — Secretaría / Dirección
                </div>
                <div className="text-[10.5px] text-slate-700">
                  {data.directorName
                    ? `Dirección: ${data.directorName}`
                    : 'Recepcionado por: ______________________________'}
                </div>
                <div className="text-[10.5px] text-slate-700">
                  Fecha de archivo: _______ / _______ / __________
                </div>
              </div>
            </div>
          </div>
        </div>

        <PreviewTraceabilityFooter data={data} pageNum={2} />
      </div>
    </div>
  );
}

export function FichaPdfPreviewModal({
  open,
  enrollment,
  student,
  allStudentEnrollments,
  institution,
  onClose,
  onSelectEnrollment,
  onPdfGenerated,
}: FichaPdfPreviewModalProps) {
  const [downloadedName, setDownloadedName] = useState<string | null>(null);

  const resolvedData = useMemo(() => {
    if (!enrollment) return null;
    return resolveFichaData({ enrollment, student, institution });
  }, [enrollment, student, institution]);

  const fileName = useMemo(() => {
    if (!enrollment) return '';
    return buildFichaFileName(enrollment, student ?? undefined);
  }, [enrollment, student]);

  if (!open || !enrollment || !resolvedData) return null;

  const handleDownloadPdf = () => {
    const saved = downloadSingleFichaPdf({ enrollment, student, institution });
    setDownloadedName(saved);
    onPdfGenerated?.(saved, enrollment);
    window.setTimeout(() => setDownloadedName(null), 3500);
  };

  const handlePrint = () => {
    onPdfGenerated?.(`Impresión A4 — ${fileName}`, enrollment);
    window.print();
  };

  const sortedYears = allStudentEnrollments
    ? [...allStudentEnrollments].sort((a, b) => b.year - a.year)
    : [enrollment];

  return (
    <div className="ficha-preview-portal fixed inset-0 z-50 bg-slate-950/70 flex flex-col print:static print:bg-white print:block">
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            Vista previa — {resolvedData.templateConfig.formTitle}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            <span className="font-mono text-[#0F3D6E] dark:text-sky-400 font-medium">{fileName}</span>
            <span aria-hidden="true">·</span>
            <span>{resolvedData.educationLevel}</span>
            {downloadedName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">PDF descargado</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sortedYears.length > 1 && onSelectEnrollment && (
            <select
              value={enrollment.id}
              onChange={(e) => {
                const found = sortedYears.find((x) => x.id === e.target.value);
                if (found) onSelectEnrollment(found);
              }}
              aria-label="Cambiar año de la ficha"
              className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-md"
            >
              {sortedYears.map((enr) => (
                <option key={enr.id} value={enr.id}>
                  Ciclo {enr.year} ({enr.courseName} {enr.division})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir A4
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] rounded-md hover:bg-[#0B2F56] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Descargar PDF
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded-md"
            aria-label="Cerrar vista previa"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-200/80 dark:bg-slate-950/90 print:p-0 print:bg-white print:overflow-visible">
        <FichaA4Sheets data={resolvedData} />
      </div>
    </div>
  );
}
