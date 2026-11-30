const concepts = [...document.querySelectorAll('.concept')]
const choices = [...document.querySelectorAll('.comparison nav a')]

function showConcept() {
  const selected = concepts.find((concept) => `#${concept.id}` === location.hash) ?? concepts[0]
  for (const concept of concepts) concept.classList.toggle('is-active', concept === selected)
  for (const choice of choices) {
    if (choice.hash === `#${selected.id}`) choice.setAttribute('aria-current', 'page')
    else choice.removeAttribute('aria-current')
  }
}

document.body.classList.add('has-script')
window.addEventListener('hashchange', showConcept)
showConcept()
