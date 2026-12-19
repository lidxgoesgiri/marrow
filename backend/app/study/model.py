from typing import Annotated

from pydantic import BaseModel, Field, model_validator

from app.normalize.tokenizer import term_key

Slug = Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$", examples=["glycolysis"])]
Phrase = Annotated[str, Field(min_length=1, max_length=60)]
MAX_ANSWER_FORMS = 60


class MicroCheck(BaseModel):
    prompt: str = Field(min_length=1, max_length=300, description="One plain-language question.")
    plain_hint: str = Field(
        min_length=1, max_length=400, description="Supportive explanation shown after an attempt."
    )
    accepts: list[Phrase] = Field(
        default_factory=list,
        max_length=24,
        description="What an answer to this question has to say, a word or two each: the "
        "action or the thing asked for. With a list, a practice answer closes the idea only "
        "when it says one of these; naming another key term is not enough. Without one, any "
        "key term the question did not give away counts.",
    )


class KeyTerm(BaseModel):
    term: Phrase = Field(description="Answer-key spelling in English.")
    aliases: list[Phrase] = Field(
        default_factory=list,
        max_length=8,
        description="Other correct English forms (abbreviations, synonyms). "
        "The strict baseline grader accepts these too.",
    )

    @model_validator(mode="after")
    def _every_form_has_a_matchable_word(self) -> "KeyTerm":
        for phrase in (self.term, *self.aliases):
            if not term_key(phrase):
                raise ValueError("every term and alias needs at least one matchable word")
        return self


class ConceptNode(BaseModel):
    id: Slug
    label: str = Field(min_length=1, max_length=120)
    plain_definition: str = Field(min_length=1, max_length=300)
    weight: int = Field(ge=1, le=5, description="Share of the meaning score.")
    key_terms: list[KeyTerm] = Field(
        min_length=1,
        max_length=6,
        description="All must appear for the concept to count as mastered.",
    )
    micro_check: MicroCheck
    misconceptions: list[Phrase] = Field(
        default_factory=list,
        max_length=40,
        description="Common wrong statements about this idea, a few words each. When the "
        "learner writes one in a sentence, the idea earns no credit and stays open.",
    )
    counts: list[int] = Field(
        default_factory=list,
        max_length=4,
        description="Numbers that are right in front of one of this idea's key terms, such "
        "as 2 for two pyruvate. Any other number there earns no credit. Empty: not checked.",
    )


class CausalLink(BaseModel):
    id: Slug
    cause_concept_id: Slug
    effect_concept_id: Slug
    connectors: list[Phrase] = Field(
        default_factory=list,
        max_length=20,
        description="Extra cause-effect words for this link, on top of the built-in list.",
    )
    description: str = Field(min_length=1, max_length=300)


class StudyPack(BaseModel):
    id: Slug
    title: str = Field(min_length=1, max_length=120)
    subject: str = Field(min_length=1, max_length=60)
    reading_level: str = Field(min_length=1, max_length=60)
    source_text: str = Field(min_length=1, max_length=8000)
    concepts: list[ConceptNode] = Field(min_length=1, max_length=8)
    causal_links: list[CausalLink] = Field(default_factory=list, max_length=6)
    is_synthetic: bool = True

    @model_validator(mode="after")
    def _ids_are_consistent(self) -> "StudyPack":
        forms = sum(1 + len(kt.aliases) for c in self.concepts for kt in c.key_terms)
        if forms > MAX_ANSWER_FORMS:
            # Grading time grows with every accepted form; keep custom lessons bounded.
            raise ValueError(f"a lesson can list at most {MAX_ANSWER_FORMS} terms and aliases")
        ids = [c.id for c in self.concepts]
        if len(set(ids)) != len(ids):
            raise ValueError("concept ids must be unique")
        for link in self.causal_links:
            if {link.cause_concept_id, link.effect_concept_id} - set(ids):
                raise ValueError(f"causal link '{link.id}' points to an unknown concept")
            if link.cause_concept_id == link.effect_concept_id:
                raise ValueError(f"causal link '{link.id}' must join two different concepts")
        return self

    def concept(self, concept_id: str) -> ConceptNode | None:
        return next((c for c in self.concepts if c.id == concept_id), None)
