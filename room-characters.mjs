export const characters = new Map([
  ['cat', '주황 고양이'], ['squirrel', '회색 다람쥐'], ['mouse', '생쥐'],
  ['shiba', '시바견'], ['puppy', '흰 강아지'], ['dachshund', '닥스훈트'],
  ['rabbit', '토끼'], ['pony', '조랑말'], ['sheep', '양'],
  ['hamster', '햄스터'], ['rooster', '닭'], ['chick', '병아리']
]);
export function sceneCharacter(member){
  if(['man','woman','neutral'].includes(member.avatar))return member.avatar;
  return characters.has(member.room_character)?member.room_character:'cat';
}
