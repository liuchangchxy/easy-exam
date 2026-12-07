import unittest

from backend.app.domain.learning import scope as scope_rules


class ScopeNormalizeTests(unittest.TestCase):
    def test_empty_config_is_an_unscoped_session(self):
        self.assertEqual(scope_rules.normalize_scope(None)["types"], [])
        self.assertFalse(scope_rules.has_scope(scope_rules.normalize_scope({})))
        self.assertFalse(scope_rules.has_scope(scope_rules.normalize_scope({"bank_ids": ["b1"]})))

    def test_normalize_cleans_and_deduplicates(self):
        scope = scope_rules.normalize_scope({
            "chapter_ids": [" c1 ", "c1", "", None, "c2"],
            "tag_ids": ["t1", "t1"],
            "types": ["single", "SUBJECTIVE"],
            "difficulties": [1, "2", 2, "x"],
        })
        self.assertEqual(scope["chapter_ids"], ["c1", "c2"])
        self.assertEqual(scope["tag_ids"], ["t1"])
        self.assertEqual(scope["types"], ["SINGLE", "SUBJECTIVE"])
        self.assertEqual(scope["difficulties"], [1, 2])
        self.assertTrue(scope_rules.has_scope(scope))

    def test_singular_aliases_are_accepted(self):
        scope = scope_rules.normalize_scope({"type": "multi", "difficulty": 3})
        self.assertEqual(scope["types"], ["MULTI"])
        self.assertEqual(scope["difficulties"], [3])


class ChapterExpansionTests(unittest.TestCase):
    CHAPTERS = [
        {"id": "root", "parent_id": None},
        {"id": "child", "parent_id": "root"},
        {"id": "grandchild", "parent_id": "child"},
        {"id": "other", "parent_id": None},
    ]

    def test_selection_includes_every_descendant(self):
        expanded = scope_rules.expand_chapters(self.CHAPTERS, ["root"])
        self.assertEqual(expanded, {"root", "child", "grandchild"})

    def test_selection_of_a_leaf_stays_exact(self):
        self.assertEqual(scope_rules.expand_chapters(self.CHAPTERS, ["grandchild"]), {"grandchild"})

    def test_no_selection_expands_to_nothing(self):
        self.assertEqual(scope_rules.expand_chapters(self.CHAPTERS, []), set())

    def test_cycles_cannot_loop_forever(self):
        cyclic = [{"id": "a", "parent_id": "b"}, {"id": "b", "parent_id": "a"}]
        self.assertEqual(scope_rules.expand_chapters(cyclic, ["a"]), {"a", "b"})


class TypeFamilyTests(unittest.TestCase):
    def test_subjective_family_matches_every_free_text_type(self):
        for qtype in ("FILL", "ESSAY", "SHORT_ANSWER", "SUBJECTIVE"):
            self.assertTrue(
                scope_rules.matches_type_filter({"type": qtype}, ["subjective"]),
                qtype,
            )
        self.assertFalse(scope_rules.matches_type_filter({"type": "SINGLE"}, ["subjective"]))

    def test_objective_family_excludes_free_text(self):
        self.assertTrue(scope_rules.matches_type_filter({"type": "JUDGE"}, ["objective"]))
        self.assertFalse(scope_rules.matches_type_filter({"type": "ESSAY"}, ["objective"]))

    def test_exact_filters_do_not_leak_into_other_types(self):
        self.assertTrue(scope_rules.matches_type_filter({"type": "MULTI"}, ["MULTI"]))
        self.assertFalse(scope_rules.matches_type_filter({"type": "MULTI"}, ["SINGLE"]))
        self.assertFalse(scope_rules.matches_type_filter({"type": "FILL"}, ["ESSAY"]))

    def test_legacy_aliases_are_folded(self):
        self.assertTrue(scope_rules.matches_type_filter({"type": "MULTI"}, ["multiple"]))
        self.assertTrue(scope_rules.matches_type_filter({"type": "JUDGE"}, ["TRUE_FALSE"]))

    def test_no_filter_accepts_everything(self):
        self.assertTrue(scope_rules.matches_type_filter({"type": "ESSAY"}, []))
        self.assertTrue(scope_rules.matches_difficulty({"difficulty": 4}, []))


class QuestionScopeTests(unittest.TestCase):
    def test_unscoped_questions_always_match(self):
        self.assertTrue(scope_rules.question_in_scope({"type": "SINGLE"}, {}))

    def test_chapter_filter_uses_the_expanded_set(self):
        scope = {"chapter_ids": ["root"]}
        expanded = {"root", "child"}
        self.assertTrue(scope_rules.question_in_scope({"chapter_id": "child"}, scope, expanded))
        self.assertFalse(scope_rules.question_in_scope({"chapter_id": "other"}, scope, expanded))

    def test_tag_filter_is_an_intersection(self):
        scope = {"tag_ids": ["t1", "t2"]}
        self.assertTrue(scope_rules.question_in_scope({"type": "SINGLE"}, scope, None, ["t2", "t9"]))
        self.assertFalse(scope_rules.question_in_scope({"type": "SINGLE"}, scope, None, ["t9"]))

    def test_difficulty_filter_is_exact(self):
        scope = {"difficulties": [1, 2]}
        self.assertTrue(scope_rules.question_in_scope({"difficulty": 1}, scope))
        self.assertFalse(scope_rules.question_in_scope({"difficulty": 5}, scope))

    def test_filters_combine_as_and(self):
        scope = {"chapter_ids": ["root"], "types": ["subjective"], "difficulties": [3]}
        expanded = {"root"}
        question = {"chapter_id": "root", "type": "ESSAY", "difficulty": 3}
        self.assertTrue(scope_rules.question_in_scope(question, scope, expanded))
        self.assertFalse(scope_rules.question_in_scope({**question, "difficulty": 1}, scope, expanded))
        self.assertFalse(scope_rules.question_in_scope({**question, "type": "SINGLE"}, scope, expanded))

    def test_describe_scope_echoes_only_known_keys(self):
        echo = scope_rules.describe_scope({
            "chapter_ids": ["c1"], "tag_ids": [], "types": ["SINGLE"],
            "difficulties": [2], "bank_ids": ["b1"],
        })
        self.assertEqual(echo, {
            "chapter_ids": ["c1"], "tag_ids": [], "types": ["SINGLE"], "difficulties": [2],
        })


if __name__ == "__main__":
    unittest.main()
