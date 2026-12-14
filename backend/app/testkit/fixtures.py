"""Synthetic study packs and audits for tests. Zero real learner data."""

from app.audit.envelope import SealedAudit
from app.audit.service import audit_recall
from app.demo.catalog import find_pack, personas
from app.study.model import CausalLink, ConceptNode, KeyTerm, MicroCheck, StudyPack


def sealed_for(persona_id: str) -> SealedAudit:
    persona = next(p for p in personas() if p.id == persona_id)
    pack = find_pack(persona.study_pack_id)
    report = audit_recall(pack, persona.recall_text, persona.channel, persona.jol_confidence)
    return SealedAudit(pack=pack, lesson_source="bundled", report=report)


def tiny_pack() -> StudyPack:
    return StudyPack(
        id="tiny-respiration",
        title="Respiration basics",
        subject="Biology",
        reading_level="Grade 8",
        source_text=(
            "Cells take in glucose and oxygen. The mitochondria release energy stored as ATP. "
            "Carbon dioxide and water are waste."
        ),
        concepts=[
            ConceptNode(
                id="inputs",
                label="Glucose and oxygen go in",
                plain_definition="Cells use glucose and oxygen.",
                weight=2,
                key_terms=[
                    KeyTerm(term="glucose", aliases=["sugar"]),
                    KeyTerm(term="oxygen", aliases=["o2"]),
                ],
                micro_check=MicroCheck(
                    prompt="Which two things does a cell take in?",
                    plain_hint="A sugar called glucose, and oxygen.",
                ),
            ),
            ConceptNode(
                id="mitochondria",
                label="Mitochondria release energy",
                plain_definition="The mitochondria release the energy.",
                weight=2,
                key_terms=[KeyTerm(term="mitochondria", aliases=["powerhouse"])],
                micro_check=MicroCheck(
                    prompt="Where is the energy released?",
                    plain_hint="In the mitochondria, the powerhouse of the cell.",
                ),
            ),
            ConceptNode(
                id="waste",
                label="Carbon dioxide and water are waste",
                plain_definition="Carbon dioxide and water are left over.",
                weight=1,
                key_terms=[KeyTerm(term="carbon dioxide", aliases=["co2"]), KeyTerm(term="water")],
                micro_check=MicroCheck(
                    prompt="What two waste products are left over?",
                    plain_hint="Carbon dioxide, which you breathe out, and water.",
                ),
            ),
        ],
        causal_links=[
            CausalLink(
                id="fuel-to-energy",
                cause_concept_id="inputs",
                effect_concept_id="mitochondria",
                description="Glucose and oxygen let the mitochondria release energy.",
            )
        ],
    )


def make_text_pdf(lines: list[str]) -> bytes:
    """Minimal one-page PDF with real text objects; no lines means a 'scanned' PDF."""

    def escape(line: str) -> str:
        return line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    body = " ".join(f"({escape(line)}) Tj T*" for line in lines)
    content = f"BT /F1 12 Tf 72 720 Td 14 TL {body} ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        "/Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(content)} >>\nstream\n{content}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    pdf = b"%PDF-1.4\n"
    offsets = []
    for number, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf += f"{number} 0 obj\n{obj}\nendobj\n".encode("latin-1")
    xref = len(pdf)
    pdf += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    pdf += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    pdf += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return pdf
