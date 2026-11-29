use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

#[derive(Deserialize, Serialize)]
pub struct Guide {
    pub name: String,
    pub version: String,
    pub source: String,
    pub description: String,
    pub categories: Vec<Category>,
}

#[derive(Deserialize, Serialize)]
pub struct Category {
    pub id: String,
    pub title: String,
    pub prerequisites: String,
    pub evidence: String,
    pub tests: Vec<Test>,
}

#[derive(Deserialize, Serialize)]
pub struct Test {
    pub id: String,
    pub title: String,
    pub what_to_test: String,
    pub look_for: String,
    pub reference: String,
}

pub static CATALOG: LazyLock<Guide> = LazyLock::new(|| {
    serde_json::from_str(include_str!("wstg.json")).expect("Bundled testing guide must be valid")
});

pub fn model_instructions() -> String {
    let mut text = String::from(
        "\n\n# WSTG testing catalog, version 4.2\nUse these scenario IDs when planning, choosing approved tools and reviewing evidence. For a guidance request, give: test ID and purpose; prerequisites; a scoped procedure using available capabilities; expected secure behavior; what to look for; evidence to record; and the next test. Mark results not tested, inconclusive, observation, verified finding or not applicable. An ID alone is not evidence of execution.\n",
    );
    for category in &CATALOG.categories {
        text.push_str(&format!(
            "\n## {}\nPrerequisites: {}\nEvidence: {}\n",
            category.title, category.prerequisites, category.evidence
        ));
        for test in &category.tests {
            text.push_str(&format!(
                "{} — {}\nTest: {}\nLook for: {}\n",
                test.id, test.title, test.what_to_test, test.look_for
            ));
        }
    }
    text
}
