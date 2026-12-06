    match /nubipEducationViewerPilot/workspace/snapshot/{part} {
      function educationPilotReader() {
        return googleAccount()
          && (request.auth.token.email == 'certification_dep@nubip.edu.ua'
            || (request.auth.token.email in [
              'a.m.omelian@gmail.com',
              'aspirantura@nubip.edu.ua',
              'igor828282i@gmail.com',
              'kulakova.luyda@gmail.com',
              'nadia.minyaylo@nubip.edu.ua',
              'viktoriia_holik@nubip.edu.ua'
            ] && isViewer()));
      }
      allow get, list: if isOwner() || educationPilotReader();
      allow create, update: if isOwner()
        && request.resource.data.revision is int
        && ((part == 'meta'
          && request.resource.data.keys().hasOnly(['revision', 'sourceRevision', 'registryRevision', 'schema', 'content', 'count'])
          && request.resource.data.sourceRevision is int
          && request.resource.data.registryRevision is int
          && request.resource.data.schema == 1
          && request.resource.data.count is int
          && request.resource.data.count >= 0
          && request.resource.data.count <= 32
          && request.resource.data.content is string
          && request.resource.data.content.size() <= 850000)
        || (part.matches('^part-([0-9]|[12][0-9]|3[01])$')
          && request.resource.data.keys().hasOnly(['revision', 'data'])
          && request.resource.data.data is string
          && request.resource.data.data.size() <= 850000));
      allow delete: if isOwner() && part != 'meta';
    }
