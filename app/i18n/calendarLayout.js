const copy = {
    title: ['Calendário de provas', 'Race calendar', 'Calendario de pruebas', 'Calendrier des épreuves'],
    short: ['Provas', 'Events', 'Pruebas', 'Épreuves'],
    saved: ['Guardadas', 'Saved', 'Guardadas', 'Favoris'],
    explore: ['Explorar', 'Explore', 'Explorar', 'Explorer'],
    compare: ['Comparar', 'Compare', 'Comparar', 'Comparer'],
    combine: ['Combinar modalidades', 'Combine disciplines', 'Combinar modalidades', 'Combiner les disciplines'],
    exact: ['Localização exata e associação', 'Exact location and association', 'Ubicación exacta y asociación', 'Lieu exact et association'],
    all: ['Todas', 'All', 'Todas', 'Toutes'],
    selected: ['selecionadas', 'selected', 'seleccionadas', 'sélectionnées'],
    search: ['Prova ou localidade', 'Event or location', 'Prueba o localidad', 'Épreuve ou lieu'],
    dates: ['Todos os meses', 'All months', 'Todos los meses', 'Tous les mois'],
    format: ['Formato', 'Format', 'Formato', 'Format'],
    type: ['Tipo de prova', 'Race type', 'Tipo de prueba', 'Type d’épreuve'],
    where: ['Onde e quando', 'Where and when', 'Dónde y cuándo', 'Où et quand'],
    limits: ['Distância, desnível e preço', 'Distance, elevation and price', 'Distancia, desnivel y precio', 'Distance, dénivelé et prix'],
    show: ['Ver resultados', 'Show results', 'Ver resultados', 'Voir les résultats'],
    source: ['Consultar fonte', 'View source', 'Consultar fuente', 'Voir la source'],
    details: ['Ficha da prova', 'Event details', 'Ficha de la prueba', 'Fiche de l’épreuve'],
    add: ['Agendar', 'Add to calendar', 'Agendar', 'Ajouter au calendrier'],
    remove: ['Retirar', 'Remove', 'Quitar', 'Retirer'],
    save: ['Guardar', 'Save', 'Guardar', 'Enregistrer'],
};
export function calendarText(language, key) {
    return copy[key][['pt','en','es','fr'].indexOf(language)] ?? copy[key][0];
}
