const {PrismaClient}=require('@prisma/client');
const db=new PrismaClient();
async function seed(){
 if(await db.customer.count())return;
 const tests=['CBC','Ferritin','TSH','Vitamin D'];
 await db.$transaction(async tx=>{
  const method=await tx.paymentMethod.upsert({where:{code:'CASH'},update:{},create:{code:'CASH',name:'نقدي'}});
  for(let n=0;n<8;n++){
   const customer=await tx.customer.create({data:{name:'حالة تجريبية '+(n+1),phone:'0000000000'+n}});
   const date=new Date(Date.now()-Math.floor(n/2)*86400000);
   const visit=await tx.visit.create({data:{visitAt:date,customerId:customer.id,patientAge:24+n,manualTotal:140+10*n}});
   await tx.analysisLineItem.create({data:{visitId:visit.id,name:tests[n%4],price:140+10*n}});
   await tx.payment.create({data:{visitId:visit.id,paidAt:date,methodId:method.id,amount:100}});
  }
 });
}
module.exports.prepare=async()=>{try{await seed()}finally{await db.$disconnect()}};
if(require.main===module)module.exports.prepare().catch(()=>{console.error('Could not initialise sample records');process.exitCode=1});
