'use strict';

const { createSocialGroupCommand } = require('../../utils/social-command');

/** Acciones sociales consolidadas: un solo slash top-level (límite Discord 100). */
module.exports = createSocialGroupCommand();
