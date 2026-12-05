# Elrazi academic catalogue — demo baseline

**Status:** configuration template for the isolated demo database, not an approved registrar catalogue.

## Source review

The current university website publicly lists faculties including Medicine, Dentistry, Pharmacy, Medical Laboratory Sciences, Medical Radiologic Sciences, Information Technology, Business Administration and Dental Technology. The official Ministry of Higher Education admission directory identifies Elrazi University as a private institution and lists it in the 2026–2027 directory.

A 2023 Sudanese higher-education admission guide gives the following historical duration information for Elrazi: Medicine 5 years, Dentistry 5 years, Pharmacy 5 years, Medical Laboratory Sciences 4 years, Nursing 4 years, and Information Technology 4 years. It also lists Radiological Sciences, Optometry, Physiotherapy and Business Administration, but the extracted section does not state all their durations. This guide is older than the 2026–2027 admission directory.

Sources:
- University website: https://elrazi.edu.sd/
- Ministry of Higher Education 2026–2027 private-institution admission directory: https://daleel.admission.gov.sd/ahli_org.htm
- Sudanese admission guide (2023 edition, Elrazi section): https://sudanembassyeg.gov.sd/cultural/files/admission-rules.pdf

The public website also lists a College of Graduate Studies and Scientific Research. The demo catalogue includes this as a ninth college with a generic department, but no postgraduate programme, duration, cohort or student is invented.\n\n## Demo programmes loaded

| Demo faculty / college | Demo programme | Years | Duration status |
|---|---|---:|---|
| Faculty of Medicine | Medicine | 5 | Historical published duration; confirm current plan |
| Faculty of Dentistry | Dentistry | 5 | Historical published duration; confirm current plan |
| Faculty of Pharmacy | Pharmacy | 5 | Historical published duration; confirm current plan |
| Medical Laboratory Sciences | Medical Laboratory Sciences | 4 | Historical published duration; confirm current plan |
| Information Technology | Information Technology | 4 | Historical published duration; confirm current plan |
| Business Administration | Business Administration | 4 | Demo baseline; confirm with registrar |
| Medical Radiologic Sciences | Medical Radiologic Sciences | 4 | **Provisional demo assumption** |
| Dental Technology | Dental Technology | 4 | **Provisional demo assumption** |

The current public website's faculty list and the older admission guide do not establish a complete, current department/specialization list, current curriculum, or approved duration for every programme. Therefore each demo faculty has one generic demo department and one generic programme. Do not treat these names or structures as the university's complete official catalogue.

## Other programmes requiring registrar confirmation

The older admission guide includes Nursing, Optometry and Physiotherapy, among other programmes. They are deliberately not counted in the eight-programme demo baseline until the registrar confirms whether they are currently active, their exact faculty/department, programme title, duration, cohort structure and approved curriculum.

## Academic structure model

The system supports:

1. College / faculty
2. Department
3. Programme and degree level\n4. Programme specialization / track\n5. Versioned curriculum linked to each cohort\n6. Programme duration and provisional-duration flag
4. Programme duration and provisional-duration flag
5. Intake cohort / batch and admission year
6. Academic year
7. Semester / term
8. Year level
9. Course and course offering
10. Student course registration
11. Student academic-history snapshots and progression decisions

The catalogue is data-driven. Adding or correcting a faculty, programme, duration, department, year level, semester, course or cohort must be an administrative configuration task, not a code change.

## Registrar confirmation required before live conversion

- Official bilingual faculty, department and programme names and codes.
- Whether a college has multiple programmes, tracks or specializations.
- Approved duration, credit hours, curriculum version and year-level structure for each programme.
- Academic calendar dates, number of semesters/terms and summer/clinical blocks.
- Course codes, prerequisites, credit hours, year level and semester placement.
- Whether cohorts are organized by admission year, curriculum version, campus, study mode or other dimensions.
- Promotion, repetition, deferment, transfer, suspension, withdrawal and graduation rules.
- Whether internships/clinical rotations are a separate stage or included in programme years.

Never overwrite a student's prior academic history when changing their current year, programme or cohort.
